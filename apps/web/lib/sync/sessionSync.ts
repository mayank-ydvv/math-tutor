import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  b64Vecs,
  createShapeId,
  getPointsFromDrawSegments,
  type Editor,
  type TLDrawShape,
  type TLImageShape,
  type TLRecord,
  type TLShapeId,
} from "tldraw";
import { addPage, notebookPages, pageHooks } from "@/components/Canvas/notebook";
import type { EncodedImage } from "@/lib/image";
import { pageAt, type NotebookPage, type PageKind } from "@/lib/pages";
import { settings } from "@/lib/settings";
import { createStore } from "@/lib/store";
import { putMark, removeMark, tutorMarks, type TutorMark } from "@/lib/tutorStore";
import type { AuthUser } from "./auth";
import { SYNCED_KINDS, diffMarks, fromPagePoints, toPagePoints } from "./convert";

export type SyncStatus = "off" | "connecting" | "live" | "error";
export const syncStatus = createStore<SyncStatus>("off");

const BUCKET = "pages";

interface PageRow {
  id: string;
  background_url: string | null;
  width: number;
  height: number;
  kind: PageKind;
}
interface StrokeRow {
  id: string;
  page_id: string;
  points: number[][];
  style: { color?: string; size?: string };
}
interface AnnotationRow {
  id: string;
  page_id: string;
  payload: TutorMark;
  created_at?: string;
}

function isDraw(r: TLRecord): r is TLDrawShape {
  return r.typeName === "shape" && r.type === "draw";
}

/**
 * Keeps one notebook session in sync with Supabase so the student can switch devices:
 * page backgrounds (Storage + `pages`), pen strokes (`strokes`, page coords) and the tutor's
 * lasting marks (`annotations`). Local changes are written as they happen; other devices'
 * changes arrive over Realtime. Every handler is O(1) per changed record (plus the
 * stroke's points), never O(page).
 */
export class SessionSync {
  private channel: RealtimeChannel | null = null;
  private readonly unsubs: Array<() => void> = [];
  /** markId ↔ annotation row id. */
  private readonly markRow = new Map<string, string>();
  private readonly rowMark = new Map<string, string>();
  /** Marks applied from another device: never written back. */
  private readonly remoteMarks = new Set<string>();
  /** stroke row id → local shape. */
  private readonly strokeShape = new Map<string, TLShapeId>();
  /** Rows this device inserted, so their Realtime echoes are ignored. */
  private readonly ownRows = new Set<string>();
  /** A page's row must exist before ink or marks that reference it. */
  private readonly pageReady = new Map<string, Promise<void>>();
  private lastMarks: ReadonlyMap<string, TutorMark> = new Map();

  constructor(
    private readonly sb: SupabaseClient,
    private readonly editor: Editor,
    private readonly sessionId: string,
    private readonly user: AuthUser,
    private readonly debug = false,
  ) {}

  /** Pull the session, then go live. Resolves true if the session already had pages. */
  async start(): Promise<boolean> {
    syncStatus.set("connecting");
    try {
      const { error } = await this.sb
        .from("sessions")
        .upsert(
          { id: this.sessionId, user_id: this.user.id, roast_level: settings.get().roastLevel },
          { onConflict: "id", ignoreDuplicates: true },
        );
      if (error) throw error;

      const remotePages = await this.loadPages();
      this.indexLocalStrokes();
      await this.loadStrokes();
      await this.loadMarks();
      await this.pushLocalOnlyPages(new Set(remotePages.map((p) => p.id)));
      this.watchLocal();
      this.subscribe();
      return remotePages.length > 0;
    } catch (e) {
      console.warn("sync failed to start", e);
      syncStatus.set("error");
      return false;
    }
  }

  // ---------- initial load ----------

  private async loadPages(): Promise<PageRow[]> {
    const { data, error } = await this.sb
      .from("pages")
      .select("id, background_url, width, height, kind")
      .eq("session_id", this.sessionId)
      .order("created_at");
    if (error) throw error;
    const rows = (data ?? []) as PageRow[];
    for (const row of rows) await this.applyPage(row);
    return rows;
  }

  private async applyPage(row: PageRow): Promise<void> {
    if (notebookPages.get().some((p) => p.id === row.id) || !row.background_url) return;
    const { data: blob, error } = await this.sb.storage.from(BUCKET).download(row.background_url);
    if (error || !blob) return console.warn("page image missing", row.id, error);
    await addPage(this.editor, { blob, w: row.width, h: row.height }, row.kind, { id: row.id, remote: true });
  }

  /** Strokes already on this device from earlier syncs (they carry meta.syncId). O(S) once. */
  private indexLocalStrokes(): void {
    for (const s of this.editor.getCurrentPageShapes()) {
      const id = s.meta.syncId;
      if (typeof id === "string") this.strokeShape.set(id, s.id);
    }
  }

  private async loadStrokes(): Promise<void> {
    const { data, error } = await this.sb
      .from("strokes")
      .select("id, page_id, points, style")
      .eq("session_id", this.sessionId);
    if (error) throw error;
    const rows = (data ?? []) as StrokeRow[];
    this.editor.store.mergeRemoteChanges(() => rows.forEach((r) => this.applyStroke(r)));
  }

  private async loadMarks(): Promise<void> {
    const { data, error } = await this.sb
      .from("annotations")
      .select("id, page_id, payload")
      .eq("session_id", this.sessionId);
    if (error) throw error;
    for (const row of (data ?? []) as AnnotationRow[]) this.applyMark(row);
    this.lastMarks = tutorMarks.get();
  }

  /** Pages made before signing in exist only here: upload them once. */
  private async pushLocalOnlyPages(remote: Set<string>): Promise<void> {
    for (const page of notebookPages.get()) {
      if (remote.has(page.id)) continue;
      const shape = this.editor
        .getCurrentPageShapes()
        .find((s) => s.type === "image" && s.meta.pageId === page.id) as TLImageShape | undefined;
      const assetId = shape?.props.assetId ?? null;
      const asset = assetId ? this.editor.getAsset(assetId) : undefined;
      const url = await this.editor.resolveAssetUrl(assetId, { shouldResolveToOriginal: true });
      if (!url || !asset || asset.type !== "image") continue;
      const blob = await (await fetch(url)).blob();
      this.pushPage(page, { blob, w: asset.props.w, h: asset.props.h });
    }
  }

  // ---------- local → remote ----------

  private watchLocal(): void {
    pageHooks.onAdded = (page, image) => this.pushPage(page, image);
    pageHooks.onRemoved = (pageId) => void this.deletePage(pageId);

    this.unsubs.push(
      tutorMarks.subscribe(() => {
        const next = tutorMarks.get();
        const { added, removed } = diffMarks(this.lastMarks, next);
        this.lastMarks = next;
        for (const m of added) if (!this.remoteMarks.has(m.id)) void this.pushMark(m);
        for (const id of removed) void this.deleteMark(id);
      }),
    );

    this.unsubs.push(
      this.editor.store.listen(
        ({ changes }) => {
          for (const rec of Object.values(changes.added)) if (isDraw(rec) && rec.props.isComplete) void this.pushStroke(rec);
          for (const [from, to] of Object.values(changes.updated)) {
            if (isDraw(to) && to.props.isComplete && !(from as TLDrawShape).props.isComplete) void this.pushStroke(to);
          }
          for (const rec of Object.values(changes.removed)) {
            const id = rec.typeName === "shape" ? rec.meta.syncId : undefined;
            if (typeof id === "string") void this.deleteRow("strokes", id);
          }
        },
        { source: "user", scope: "document" },
      ),
    );

    this.unsubs.push(
      settings.subscribe(() => {
        void this.sb.from("sessions").update({ roast_level: settings.get().roastLevel }).eq("id", this.sessionId);
      }),
    );
  }

  private pushPage(page: NotebookPage, image: EncodedImage): void {
    const ready = (async () => {
      const path = `${this.user.id}/${this.sessionId}/${page.id}.webp`;
      const up = await this.sb.storage.from(BUCKET).upload(path, image.blob, { contentType: "image/webp", upsert: true });
      if (up.error) throw up.error;
      this.ownRows.add(page.id);
      const { error } = await this.sb.from("pages").insert({
        id: page.id,
        session_id: this.sessionId,
        background_url: path,
        width: image.w,
        height: image.h,
        kind: page.kind,
      });
      if (error) throw error;
    })().catch((e: unknown) => console.warn("page upload failed", e));
    this.pageReady.set(page.id, ready);
  }

  private async deletePage(pageId: string): Promise<void> {
    await this.pageReady.get(pageId);
    // Row delete cascades to its strokes and annotations.
    await this.sb.from("pages").delete().eq("id", pageId);
    await this.sb.storage.from(BUCKET).remove([`${this.user.id}/${this.sessionId}/${pageId}.webp`]);
  }

  private async pushStroke(shape: TLDrawShape): Promise<void> {
    if (typeof shape.meta.syncId === "string") return;
    const b = this.editor.getShapePageBounds(shape.id);
    const page = b ? pageAt(notebookPages.get(), b.center.x, b.center.y) : null;
    if (!page) return;
    const id = crypto.randomUUID();
    this.ownRows.add(id);
    this.strokeShape.set(id, shape.id);
    this.editor.run(() => this.editor.updateShape({ id: shape.id, type: "draw", meta: { ...shape.meta, syncId: id } }), {
      history: "ignore",
    });
    const pts = getPointsFromDrawSegments(shape.props.segments, shape.props.scaleX, shape.props.scaleY);
    await this.pageReady.get(page.id);
    const { error } = await this.sb.from("strokes").insert({
      id,
      page_id: page.id,
      session_id: this.sessionId,
      points: toPagePoints(pts, shape.x, shape.y, page.rect),
      style: { color: shape.props.color, size: shape.props.size },
    });
    if (error) console.warn("stroke upload failed", error);
  }

  private async pushMark(m: TutorMark): Promise<void> {
    const id = crypto.randomUUID();
    this.ownRows.add(id);
    this.markRow.set(m.id, id);
    this.rowMark.set(id, m.id);
    await this.pageReady.get(m.pageId);
    const lineId = "lineId" in m ? m.lineId : "anchor" in m ? m.anchor : null;
    const { error } = await this.sb.from("annotations").insert({
      id,
      page_id: m.pageId,
      session_id: this.sessionId,
      kind: m.kind,
      line_id: lineId,
      payload: m,
    });
    if (error) console.warn("mark upload failed", error);
  }

  private async deleteMark(markId: string): Promise<void> {
    const row = this.markRow.get(markId);
    this.remoteMarks.delete(markId);
    if (!row) return;
    this.markRow.delete(markId);
    this.rowMark.delete(row);
    await this.deleteRow("annotations", row);
  }

  private async deleteRow(table: "strokes" | "annotations", id: string): Promise<void> {
    if (table === "strokes") this.strokeShape.delete(id);
    const { error } = await this.sb.from(table).delete().eq("id", id);
    if (error) console.warn(`delete from ${table} failed`, error);
  }

  // ---------- remote → local ----------

  private subscribe(): void {
    const own = `session_id=eq.${this.sessionId}`;
    this.channel = this.sb
      .channel(`session:${this.sessionId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "annotations", filter: own }, (p) =>
        this.applyMark(p.new as AnnotationRow),
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "annotations" }, (p) =>
        this.onMarkDeleted(String((p.old as { id?: string }).id)),
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "strokes", filter: own }, (p) =>
        this.editor.store.mergeRemoteChanges(() => this.applyStroke(p.new as StrokeRow)),
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "strokes" }, (p) =>
        this.onStrokeDeleted(String((p.old as { id?: string }).id)),
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "pages", filter: own }, (p) => {
        const row = p.new as PageRow;
        if (!this.ownRows.has(row.id)) void this.applyPage(row);
      })
      .subscribe((state) => {
        syncStatus.set(state === "SUBSCRIBED" ? "live" : state === "CHANNEL_ERROR" || state === "TIMED_OUT" ? "error" : "connecting");
      });
  }

  private applyMark(row: AnnotationRow): void {
    if (this.ownRows.has(row.id) || this.rowMark.has(row.id)) return;
    const m = row.payload;
    if (!m || !SYNCED_KINDS.has(m.kind) || !Array.isArray(m.bbox)) return;
    if (this.debug && row.created_at) {
      console.debug(`[sync] mark arrived ${Math.round(Date.now() - Date.parse(row.created_at))} ms after it was saved`);
    }
    this.remoteMarks.add(m.id);
    this.markRow.set(m.id, row.id);
    this.rowMark.set(row.id, m.id);
    putMark(m);
  }

  private onMarkDeleted(rowId: string): void {
    const markId = this.rowMark.get(rowId);
    if (!markId) return;
    this.rowMark.delete(rowId);
    this.markRow.delete(markId); // so the local removal below isn't written back
    removeMark(markId);
  }

  /** Must run inside mergeRemoteChanges, so local watchers (source "user") ignore it. */
  private applyStroke(row: StrokeRow): void {
    if (this.ownRows.has(row.id) || this.strokeShape.has(row.id) || row.points.length === 0) return;
    const page = notebookPages.get().find((p) => p.id === row.page_id);
    if (!page) return;
    const { x, y, points } = fromPagePoints(row.points, page.rect);
    const id = createShapeId();
    this.strokeShape.set(row.id, id);
    this.editor.createShape<TLDrawShape>({
      id,
      type: "draw",
      x,
      y,
      meta: { syncId: row.id },
      props: {
        segments: [{ type: "free", path: b64Vecs.encodePoints(points, 3), dim: 3 }],
        color: (row.style.color as TLDrawShape["props"]["color"]) ?? "black",
        size: (row.style.size as TLDrawShape["props"]["size"]) ?? "m",
        isComplete: true,
      },
    });
  }

  private onStrokeDeleted(rowId: string): void {
    const shapeId = this.strokeShape.get(rowId);
    if (!shapeId) return;
    this.strokeShape.delete(rowId);
    this.editor.store.mergeRemoteChanges(() => this.editor.deleteShapes([shapeId]));
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    pageHooks.onAdded = undefined;
    pageHooks.onRemoved = undefined;
    if (this.channel) void this.sb.removeChannel(this.channel);
    this.channel = null;
    syncStatus.set("off");
  }
}
