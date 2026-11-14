import Link from "next/link";
import { SettingsForm } from "./SettingsForm";

export default function SettingsPage() {
  return (
    <main className="paper">
      <div className="shell">
        <h1>Settings</h1>
        <p className="lede">Saved on this device.</p>
        <SettingsForm />
        <p>
          <Link href="/">Back home</Link>
        </p>
      </div>
    </main>
  );
}
