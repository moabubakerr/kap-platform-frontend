import type * as React from 'react';

/**
 * Props that make a non-button element (a table row, a card) work like a button
 * for the keyboard too: focusable, Enter / Space run the click.
 *   <tr {...clickable(() => open(t))} className="…">
 */
export function clickable(f: (() => void) | undefined): Pick<React.HTMLAttributes<HTMLElement>, 'onClick' | 'onKeyDown' | 'tabIndex'> {
  if (!f) return {};
  return {
    onClick: f,
    tabIndex: 0,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        f();
      }
    },
  };
}
