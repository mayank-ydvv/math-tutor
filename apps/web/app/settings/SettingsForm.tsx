"use client";

import { useEffect } from "react";
import { hydrateSettings, settings, updateSettings, type TutorSettings } from "@/lib/settings";
import { useStore } from "@/lib/store";

const ROAST: Array<{ level: TutorSettings["roastLevel"]; name: string; example: string }> = [
  { level: 0, name: "Off", example: "Check the sign when you moved the 3." },
  { level: 1, name: "Light", example: "Tiny slip: that 3 changed sides without changing sign." },
  { level: 2, name: "Sarcastic", example: "Ah yes, the famous self-flipping plus sign." },
  { level: 3, name: "Full roast", example: "That 3 crossed the equals sign and you forgot to tell it." },
];

export function SettingsForm() {
  const s = useStore(settings);
  useEffect(() => {
    hydrateSettings();
  }, []);

  return (
    <form className="settings" onSubmit={(e) => e.preventDefault()}>
      <fieldset>
        <legend>Roast mode</legend>
        <p className="hint">Teases silly mistakes like sign errors. It roasts the math, never you, and never on genuinely hard steps.</p>
        <div className="segmented" role="radiogroup" aria-label="Roast level">
          {ROAST.map((r) => (
            <label key={r.level} data-checked={s.roastLevel === r.level}>
              <input
                type="radio"
                name="roast"
                value={r.level}
                checked={s.roastLevel === r.level}
                onChange={() => updateSettings({ roastLevel: r.level })}
              />
              {r.name}
            </label>
          ))}
        </div>
        <p className="example" aria-live="polite">
          “{ROAST[s.roastLevel]!.example}”
        </p>
      </fieldset>

      <fieldset>
        <legend>Listening</legend>
        <label className="switch">
          <input
            type="checkbox"
            checked={s.requireWakeWord}
            onChange={(e) => updateSettings({ requireWakeWord: e.target.checked })}
          />
          <span>
            <strong>Only answer “hey tutor”</strong>
            <small>For noisy rooms: the tutor ignores anything that doesn’t start with “hey tutor”.</small>
          </span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={s.headphones} onChange={(e) => updateSettings({ headphones: e.target.checked })} />
          <span>
            <strong>I’m using headphones</strong>
            <small>Talking over the tutor interrupts it. Leave off with speakers, so it can’t hear itself.</small>
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>Practice</legend>
        <label className="switch">
          <input type="checkbox" checked={s.examMode} onChange={(e) => updateSettings({ examMode: e.target.checked })} />
          <span>
            <strong>Exam-practice mode</strong>
            <small>Hints only: the tutor never writes steps or full solutions for you.</small>
          </span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={s.chime} onChange={(e) => updateSettings({ chime: e.target.checked })} />
          <span>
            <strong>Mistake chime</strong>
            <small>A soft sound when a step is circled. Otherwise the tutor stays silent until you ask.</small>
          </span>
        </label>
      </fieldset>
    </form>
  );
}
