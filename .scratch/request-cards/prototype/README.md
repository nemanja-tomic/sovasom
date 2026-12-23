# One-click requests

**Option A is the approved design.** Each card has its own coffee choice
and quantity controls. Colleagues can adjust an item without leaving the
grid or finding it again in the request summary.

Open [index.html](index.html) in a browser. It runs offline and starts on
**Choose items**. To try the full journey, select **Office runs**, then
**Choose items** under **Today’s run**. Reload to reset your own request.

## Try the approved flow

1. Start with six available items across both shops. **Load more** reveals
   the rest. On a phone, tap **Your request** to see the summary.
2. Tap **+** on a flat white three times quickly. The quantity and estimate
   change on every tap. After the pause, **Saving** changes to **Sent**.
   **Undo** removes just the last tap, leaving two Specialty coffees.
3. Select Blend on the same card and tap **+**. Use **−** to remove the
   Blend. The two Specialty coffees stay in the request.
4. Return to **Office runs** and select **Edit request**. Remove both
   coffees. Removing the last item withdraws the request. **Undo** restores
   one coffee.

The bottom bar belongs to the prototype. Its arrows switch between A and
the earlier alternatives B and C. The role button cycles through Admin,
Member and Maintainer. Only Admin sees **Run history** and **Colleagues**.

## Office favourites

Office administrators and menu maintainers can select and reorder up to
six items in **Menus**. The list spans both shops. Each coffee occupies
one slot. The app does not calculate popularity from past runs.

Remove a favourite and try adding Latte. Switch to Maintainer and mark
Latte unavailable. Fill empty slots by alternating shops in menu order,
skipping duplicates. These temporary picks do not change the curated list.
Restoring availability restores the favourite. Retiring it removes it.
Keep saved quantities removable even if the item becomes unavailable.

Changes should reach every open grid immediately. To simulate this across
tabs, serve the reference from the repository root.

```sh
uv run --frozen python -m http.server 4298 --bind 127.0.0.1 --directory .scratch/request-cards/prototype
```

Open the local preview in two tabs in the same browser. Keep one on the
grid and edit **Menus** in the other. Only menu changes cross tabs in this
simulation. Closing all tabs clears the shared demo menu.

## Saving and recovery

Use one trailing 300 ms debounce for the entire request. Skip unchanged
saves. Flush on in-app navigation and throughout the last five seconds.
Allow one save at a time and send later changes after confirmation.
Undo targets the last tap until another change, conflict, reload or closing.

Expand **Prototype controls** below the grid to inspect the save count,
fail a save or simulate the final five seconds. A failed save shows
**Checking**, restores confirmed quantities and offers **Retry** while
the change is still valid and the run is open.

## Rollout and limits

Start with the next new run. Let a run already underway finish with its
existing controls. Preserve historical notes on their original request
lines. New runs have no note input. Revisit notes after user feedback.

This simulation uses sample data and local timers. The live app must
reconcile failed saves and concurrent edits against the server, show what
did not save, and never replay a tap blindly. The server decides whether
a change arrived before closing. No changes or Undo are allowed after that.
