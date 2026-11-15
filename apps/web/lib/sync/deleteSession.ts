import { env } from "@/lib/env";
import { supabase } from "./supabase";

/** tldraw keeps each notebook in IndexedDB under this prefix + its persistence key. */
const LOCAL_DB_PREFIX = "TLDRAW_DOCUMENT_v2";

function deleteLocalDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/**
 * Delete a session everywhere (spec §12): its database rows (the delete cascades to pages,
 * strokes, marks and OCR lines; RLS ensures it's the user's own), its page images, the
 * API's in-memory OCR text, and this device's local copy. Raw audio is never stored.
 */
export async function deleteSession(sessionId: string, userId: string | null): Promise<void> {
  const sb = supabase();
  let pageIds: string[] = [];
  if (sb && userId) {
    const { data } = await sb.from("pages").select("id").eq("session_id", sessionId);
    pageIds = (data ?? []).map((r: { id: string }) => r.id);
    if (pageIds.length) {
      await sb.storage.from("pages").remove(pageIds.map((id) => `${userId}/${sessionId}/${id}.webp`));
    }
    const { error } = await sb.from("sessions").delete().eq("id", sessionId);
    if (error) throw new Error(`Couldn't delete the session: ${error.message}`);
  }
  const qs = pageIds.map((id) => `pageId=${encodeURIComponent(id)}`).join("&");
  await fetch(`${env.NEXT_PUBLIC_API_URL}/sessions/${encodeURIComponent(sessionId)}${qs ? `?${qs}` : ""}`, {
    method: "DELETE",
  }).catch(() => undefined); // the API only holds a cache; failing here loses nothing
  await deleteLocalDb(`${LOCAL_DB_PREFIX}notebook-${sessionId}`);
}
