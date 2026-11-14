/** Keep the screen on while listening (spec §10, iOS/Android). Best effort: unsupported or
 * refused wake locks are ignored. Re-acquired when the tab becomes visible again. */
export class ScreenWakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;

  private readonly onVisible = () => {
    if (this.wanted && document.visibilityState === "visible") void this.acquire();
  };

  async enable(): Promise<void> {
    this.wanted = true;
    document.addEventListener("visibilitychange", this.onVisible);
    await this.acquire();
  }

  private async acquire(): Promise<void> {
    if (this.sentinel || !("wakeLock" in navigator)) return;
    try {
      this.sentinel = await navigator.wakeLock.request("screen");
      this.sentinel.addEventListener("release", () => {
        this.sentinel = null;
      });
    } catch {
      // denied (e.g. battery saver) or not allowed in this context
    }
  }

  disable(): void {
    this.wanted = false;
    document.removeEventListener("visibilitychange", this.onVisible);
    void this.sentinel?.release();
    this.sentinel = null;
  }
}
