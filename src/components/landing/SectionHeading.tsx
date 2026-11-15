import { Reveal } from "./hooks";

export default function SectionHeading({
  eyebrow,
  title,
  align = "left",
}: {
  eyebrow: string;
  title: string;
  align?: "left" | "center";
}) {
  return (
    <Reveal className={align === "center" ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}>
      <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-accent [&:lang(ko)]:tracking-[0.06em]">{eyebrow}</p>
      <h2 className="mt-4 text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.035em] sm:text-5xl lg:text-6xl">
        {title}
      </h2>
    </Reveal>
  );
}
