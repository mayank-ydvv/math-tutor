import Link from "next/link";

export default function SettingsPage() {
  return (
    <main className="paper">
      <div className="shell">
        <h1>Settings</h1>
        <p className="lede">Roast level, exam-practice mode and voice options arrive in Phase 4.</p>
        <p>
          <Link href="/">Back home</Link>
        </p>
      </div>
    </main>
  );
}
