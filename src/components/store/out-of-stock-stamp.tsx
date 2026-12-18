import { cn } from "@/lib/utils";

/** A red rubber-stamp "OUT OF STOCK" laid over a product picture (drawn in CSS, no image file). */
export function OutOfStockStamp({ size = "card" }: { size?: "card" | "lg" }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center" data-testid="out-of-stock-stamp">
      <span
        className={cn(
          "-rotate-12 select-none whitespace-nowrap rounded-[3px] border-[#d0141c] bg-white font-display font-black uppercase leading-none text-[#d0141c] shadow-lg outline outline-offset-2 outline-[#d0141c]",
          size === "lg" ? "border-[5px] px-5 py-3 text-4xl tracking-wide outline-[3px]" : "border-2 px-1.5 py-1 text-[10px] tracking-tight outline-1 sm:border-[3px] sm:px-3 sm:py-1.5 sm:text-lg sm:outline-2",
        )}
      >
        Out of stock
      </span>
    </div>
  );
}
