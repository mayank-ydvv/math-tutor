import Link from "next/link";
import { ApiStatus } from "@/components/ApiStatus";
import { AccountCard } from "@/components/Auth/AccountCard";
import { StartSessionButton } from "@/components/StartSessionButton";

const FEATURES: ReadonlyArray<[string, string]> = [
  ["Ask out loud", "the tutor answers only when you're talking to it."],
  ["Hints, not answers", "a nudge toward the next idea, escalating only if you're stuck."],
  ["Mistakes circled", "a red circle and a short note after you pause."],
  ["Finish this", "the next line written on your page in handwriting."],
  ["Graph it", "a plot placed right next to the problem."],
  ["Paper mode", "photograph your notebook and get the same help."],
];

export default function Home() {
  return (
    <main className="paper">
      <div className="shell">
        <h1>Your notebook, with a tutor in it.</h1>
        <p className="lede">Write as usual. When you get stuck, just ask, and the help lands on your page.</p>
        <div className="actions">
          <StartSessionButton />
          <Link className="btn-ghost" href="/settings">
            Settings
          </Link>
        </div>
        <ApiStatus />
        <h2>What it does</h2>
        <ul className="features">
          {FEATURES.map(([name, text]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ul>
        {/* Below the fold-critical content: it appears once sign-in status loads, and
            anything above it must not move when it does (layout shift). */}
        <AccountCard />
      </div>
    </main>
  );
}
