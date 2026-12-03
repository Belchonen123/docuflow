"use client";

import { Modal } from "@/app/components/ui/Modal";
import { isMacPlatform } from "@/app/lib/keyboard";
import { useEffect, useState } from "react";

type Row = { id: string; combo: string; description: string };

function ShortcutCheatsheetSections(mac: boolean): { title: string; rows: Row[] }[] {
  const mod = mac ? "⌘" : "Ctrl";

  return [
    {
      title: "Selection",
      rows: [
        {
          id: "select-all",
          combo: `${mod}+A`,
          description: "Select all fields on the current page",
        },
        {
          id: "clear",
          combo: "Esc",
          description: "Clear selection and reset the palette tool",
        },
      ],
    },
    {
      title: "Movement",
      rows: [
        {
          id: "nudge",
          combo: "↑ ↓ ← →",
          description: "Nudge selected fields by 0.5%",
        },
        {
          id: "nudge-shift",
          combo: "⇧ + arrows",
          description: "Nudge selected fields by 5%",
        },
      ],
    },
    {
      title: "Editing",
      rows: [
        {
          id: "delete",
          combo: "Delete · ⌫",
          description: "Delete selected fields",
        },
        {
          id: "duplicate",
          combo: `${mod}+D`,
          description: "Duplicate selected fields (offset 2%)",
        },
        {
          id: "copy",
          combo: `${mod}+C`,
          description: "Copy selected fields to clipboard",
        },
        {
          id: "paste",
          combo: `${mod}+V`,
          description: "Paste fields onto the current page",
        },
      ],
    },
    {
      title: "History",
      rows: [
        {
          id: "undo",
          combo: `${mod}+Z`,
          description: "Undo",
        },
        {
          id: "redo",
          combo: mac ? "⇧⌘Z · ⌘Y" : "⇧+Ctrl+Z · Ctrl+Y",
          description: "Redo",
        },
      ],
    },
    {
      title: "View",
      rows: [
        {
          id: "help",
          combo: "?",
          description: "Open keyboard shortcuts (Shift + /)",
        },
        {
          id: "grid",
          combo: "g",
          description: "Toggle alignment grid",
        },
      ],
    },
  ];
}

export function ShortcutCheatsheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    setMac(isMacPlatform());
  }, []);

  const sections = ShortcutCheatsheetSections(mac);

  return (
    <Modal
      open={open}
      onClose={onClose}
      titleId="shortcut-cheatsheet-title"
      panelClassName="max-w-lg"
    >
      <div className="border-b border-neutral-200 px-5 py-4">
        <h2 id="shortcut-cheatsheet-title" className="text-lg font-semibold text-neutral-900">
          Keyboard shortcuts
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          Shortcuts work when a text field is not focused.
        </p>
      </div>
      <div className="divide-y divide-neutral-100 px-5 py-4">
        {sections.map((section) => (
          <div key={section.title} className="py-4 first:pt-0 last:pb-0">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              {section.title}
            </h3>
            <ul className="flex flex-col gap-3">
              {section.rows.map((row) => (
                <li key={row.id} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <span className="shrink-0 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 font-mono text-xs font-medium text-neutral-800 tabular-nums">
                    {row.combo}
                  </span>
                  <span className="min-w-0 flex-1 text-sm leading-snug text-neutral-700">
                    {row.description}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-neutral-200 px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-lg border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          Close
        </button>
      </div>
    </Modal>
  );
}
