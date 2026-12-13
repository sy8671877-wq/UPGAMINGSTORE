// Shared class strings. Kept out of "use client" modules so server components can import real strings.
export const inputClass =
  "w-full rounded-xl border border-line bg-coal-2 px-3.5 h-11 text-sm text-fg placeholder:text-faint transition focus:border-neon focus:outline-none focus:ring-2 focus:ring-neon/25 aria-[invalid=true]:border-danger";
export const textareaClass = inputClass.replace("h-11", "h-auto py-2.5");
