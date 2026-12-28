# 2. Select is the browser's own control

**Decision.** Dialog, side panel and tabs use Radix. Select uses the browser's `<select>`, although the plan asks for Radix-based components.

**Why.** While open, Radix's Select fails axe's `aria-hidden-focus` check. Every component must pass axe, and that rule matters more. The browser's control also works with the keyboard, screen readers and phones without any code of ours.

**Cost.** The open menu looks like the operating system's, and options can only hold text.

**Alternatives.** Ignoring that axe rule (it would weaken a test). Writing our own list box (a lot of work to do well).
