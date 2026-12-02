"use client";

import { useState } from "react";
import { t } from "@/lib/i18n/t";
import { useLang } from "@/lib/i18n/LanguageContext";
import { dict } from "@/lib/i18n/dictionary";

type Props = {
  value: number | null;
  min?: number;
  max?: number;
  default_value?: number;
  step?: number;
  onChange: (v: number) => void;
};

function decimalPlaces(step: number): number {
  const s = step.toString();
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : s.length - dot - 1;
}

// Integer-based step arithmetic avoids floating-point drift (e.g. 7.9 + 0.1 = 7.999…)
function stepped(from: number, delta: number, step: number): number {
  const factor = Math.pow(10, decimalPlaces(step));
  return (Math.round(from * factor) + delta * Math.round(step * factor)) / factor;
}

export function NumericCounter({ value, min = 0, max = 9999, default_value, step = 1, onChange }: Props) {
  const { lang } = useLang();
  const initialValue = default_value !== undefined ? default_value : min;
  // draft holds the raw string while the user is mid-edit; null means "show parent value"
  const [draft, setDraft] = useState<string | null>(null);
  // Shown when a typed value was outside min/max — it used to revert silently.
  const [rangeNotice, setRangeNotice] = useState(false);

  function decrement() {
    setDraft(null);
    if (value === null) return;
    const next = stepped(value, -1, step);
    if (next >= min) onChange(next);
  }

  // A measured decimal with no sensible resting value (a pH reading) must be typed:
  // tapping opens an empty input with the keypad instead of filling in the floor (0.0),
  // which a worker could submit without measuring.
  const typeToSet = default_value === undefined && !Number.isInteger(step) && min <= 0;

  // Tapping the placeholder just initialises the field at its resting value, so a
  // legitimate min reading (0 flowers, 0 kg) is still one tap away.
  function initialize() {
    if (typeToSet) { setDraft(""); return; }
    setDraft(null);
    onChange(initialValue);
  }

  function increment() {
    setDraft(null);
    if (value === null) {
      if (typeToSet) { setDraft(""); return; }
      // "+" from an unset field gives the task's default if it has one, otherwise the
      // smallest real amount: one step above a 0 floor (a 0 reading is what "tap to set"
      // is for), or the floor itself when it's already above 0 (5 min, 0.5 kg).
      onChange(default_value !== undefined ? default_value : min > 0 ? min : Math.min(max, stepped(min, 1, step)));
      return;
    }
    const next = stepped(value, 1, step);
    if (next <= max) onChange(next);
  }

  function commitDraft() {
    if (draft === null) return;
    const n = parseFloat(draft);
    const ok = !isNaN(n) && n >= min && n <= max;
    if (ok) onChange(stepped(n, 0, step));
    setRangeNotice(!ok && draft.trim() !== "");
    setDraft(null);
  }

  const displayValue = draft !== null ? draft : value !== null ? String(value) : "";

  return (
    <div>
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={decrement}
        disabled={value === null || value <= min}
        className="flex h-15 w-15 items-center justify-center rounded-lg border border-line bg-surface-alt text-2xl font-bold text-body active:bg-surface-press disabled:opacity-30"
      >
        <span aria-hidden>−</span>
        <span className="sr-only">−{step}</span>
      </button>

      {value === null && draft === null ? (
        <button
          type="button"
          onClick={initialize}
          className="h-15 w-28 rounded-lg border-2 border-dashed border-line text-center text-lg text-muted"
        >
{t(dict.numericTapToSet, lang)}
        </button>
      ) : (
        <input
          type="number"
          value={displayValue}
          min={min}
          max={max}
          step={step}
          inputMode={Number.isInteger(step) ? "numeric" : "decimal"}
          autoFocus={draft === ""}
          onChange={(e) => { setDraft(e.target.value); setRangeNotice(false); }}
          onBlur={commitDraft}
          className="h-15 w-28 rounded-lg border border-line text-center text-2xl font-bold text-ink focus:border-primary focus:outline-none [&::-webkit-inner-spin-button]:hidden [&::-webkit-outer-spin-button]:hidden"
        />
      )}

      <button
        type="button"
        onClick={increment}
        disabled={value !== null && value >= max}
        // Solid primary: increment is the dominant action, and a solid vs outlined
        // pair stays distinguishable in direct sunlight where two pale fills would not.
        className="flex h-15 w-15 items-center justify-center rounded-lg bg-primary text-2xl font-bold text-white active:bg-primary-press disabled:opacity-30"
      >
        <span aria-hidden>+</span>
        <span className="sr-only">+{step}</span>
      </button>
    </div>
    {rangeNotice && (
      <p role="alert" className="mt-2 text-base font-semibold text-warning-ink">
        {t(dict.numberRangeNotice, lang).replace("{min}", String(min)).replace("{max}", String(max))}
      </p>
    )}
    </div>
  );
}
