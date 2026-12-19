"use client";

import { useEffect } from "react";

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export default function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-play-title"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl shadow-black/70"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="space-y-0.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-amber-300">
              Field Manual
            </p>
            <h2
              id="how-to-play-title"
              className="text-lg font-semibold text-slate-100"
            >
              How to Play
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close How to Play guide"
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            Esc
          </button>
        </div>

        <div className="space-y-4 px-5 py-4 text-sm text-slate-300">
          <section className="space-y-1.5">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-sky-300">
              1. Controls
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">
                  WASD
                </kbd>
                <span>Move around the room</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">
                  E
                </kbd>
                <span>Interact with nearby target</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">
                  Enter
                </kbd>
                <span>Send action to AI GM</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">
                  Esc
                </kbd>
                <span>Return to movement</span>
              </div>
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-300">
              2. Solving the Mystery
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-300">
              <li>
                Inspect the <strong className="text-slate-100">clue station</strong> first to
                uncover evidence, timestamps, or hidden notes.
              </li>
              <li>
                Question or confront the{" "}
                <strong className="text-slate-100">suspect NPC</strong>—watch their mood
                shift as you earn their trust or present proof.
              </li>
              <li>
                Use discovered codes or clues on the{" "}
                <strong className="text-slate-100">locked container</strong> to claim the
                escape key item, then unlock the{" "}
                <strong className="text-slate-100">Exit Door</strong>.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-300">
              3. Multiplayer &amp; New Mysteries
            </h3>
            <p className="text-xs leading-relaxed text-slate-300">
              Open a second browser tab to cooperate in real time—your team shares the
              inventory and live narration log. Hit{" "}
              <strong className="text-slate-100">New Mystery</strong> anytime to generate a
              completely fresh themed room with new clues and secrets.
            </p>
          </section>
        </div>

        <div className="flex justify-end border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
