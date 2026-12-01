# BUG-029 · Preview, then Save, saves a different stretch than the one previewed

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

With the end on "now" (the default), Save sends the stretch as it is at the moment Save is tapped, not the one just previewed — after watching a 2-minute preview, the saved video starts where the preview ended.

## Where

- **Page / screen / endpoint:** front → game page (`/s/:shareToken`) → Save the last … → Preview → Save
- **Account / role:** anyone with the game link
- **Environment:** all

## Steps to reproduce

1. On a Recording game, don't touch the handles, tap Preview, watch it to the end, tap Save.

## Expected

The saved video is the stretch that was previewed.

## Actual

The saved stretch has moved on with "now" — it may not overlap the preview at all.

## Root cause

[SaveStretch.jsx:136-139](../../../front/src/pages/Public/Session/components/SaveStretch.jsx#L136): with the end on "now",
`to = played` and `from = to - 120` both move every second. BUG-016 froze the *preview's* stretch,
but `onSave` (`:176-179`) still sends the live `from` / `to`. Pre-existing, reachable since the
preview plays (BUG-016). Found in QA round 2; confirmed in code.

## Resolution

Tapping Preview pins the handles to the previewed stretch (`SaveStretch.jsx`), so Save sends exactly what was watched; moving a handle closes the preview as before.
