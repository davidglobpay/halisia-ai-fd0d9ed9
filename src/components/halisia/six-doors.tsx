import { Link } from "@tanstack/react-router";
import { DoorArt } from "@/components/halisia/door-art";
import { DOORS } from "@/lib/voice-commands";

/**
 * The six doors: the whole platform as six pictures and six short words.
 * Each door is one large link, so it works for a child, a thumb, a keyboard
 * and a screen reader without separate treatment.
 */
export function SixDoors() {
  return (
    <section
      id="doors"
      aria-labelledby="doors-title"
      data-testid="six-doors"
      className="land-ground relative overflow-hidden py-10 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4">
        <h2 id="doors-title" className="max-w-[14ch] text-[clamp(2.1rem,7vw,3.6rem)]">
          What do you want to do with land?
        </h2>
        <p className="mt-2 text-lg text-foreground">
          Tap a picture, or press the green button and say it.
        </p>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
          {DOORS.map((d) => (
            <li key={d.key}>
              <Link
                to={d.to}
                viewTransition
                className="liquid liquid-tile dew flex h-full flex-col p-2.5 pb-4"
                style={{ ["--door" as string]: `var(--door-${d.key})` }}
              >
                <span className="relative block aspect-[1.28] overflow-hidden rounded-[22px] bg-[var(--door)]">
                  <DoorArt door={d.key} />
                </span>
                <span className="mx-1.5 mt-3 flex flex-wrap items-baseline gap-x-2 font-display text-[clamp(1.4rem,5.5vw,1.9rem)] font-bold leading-none tracking-tight">
                  {d.label}
                  <span lang="sw" className="text-base font-medium text-[var(--door)]">
                    {d.sw}
                  </span>
                </span>
                <span className="mx-1.5 mt-2 text-[15px] leading-snug text-foreground">
                  {d.say}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
