import { ArrowRight } from 'lucide-react';
import { LINKS } from './data';
import { LogoMark } from './ui';
import { HeroCtas, LiveLibrary } from './HeroLibrary';

/* Server-rendered so the headline, sub line and buttons are in the first HTML.
   The rise-in is CSS only; prefers-reduced-motion is handled in home.css. */
const rise = (d: number) => ({
  animationDelay: `${d}ms`
});
export function Hero() {
  return <section className="relative overflow-hidden" aria-labelledby="hero-title">
      <div className="lamp pointer-events-none absolute inset-0" aria-hidden />
      <div className="shelf-lines pointer-events-none absolute inset-x-0 top-0 h-[720px]" aria-hidden />
      <div className="relative mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] items-center gap-14 px-4 pb-28 pt-14 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:pb-32 lg:pt-20">
        <div className="min-w-0">
          <a href={`${LINKS.github}/releases`} target="_blank" rel="noreferrer" className="fade-in inline-flex items-center gap-2 rounded-full border border-border bg-[var(--elevated)] py-1 pl-1 pr-3 text-[13px] text-muted-foreground transition hover:text-foreground" style={rise(0)}>
            <span className="rounded-full bg-primary px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-foreground">New</span>
            Suwayomi, rTorrent and foldable layouts
            <ArrowRight className="size-3.5" aria-hidden />
          </a>
          <h1 id="hero-title" className="fade-in mt-6 text-balance text-[42px] font-semibold leading-[1.03] tracking-[-0.035em] text-foreground sm:text-[56px] lg:text-[58px]" style={rise(80)}>
            Manga, comics and books, watched for you.
          </h1>
          <p className="fade-in mt-6 max-w-[520px] text-[17.5px] leading-[1.6] text-muted-foreground" style={rise(160)}>
            A self-hosted manager for manga, comics, light novels, ebooks and audiobooks. It watches for new releases, sends them to your own download client and files them into a library you can read in the browser or on your phone.
          </p>
          <div className="fade-in mt-8 flex flex-wrap gap-3" style={rise(240)}>
            <HeroCtas />
          </div>
          <div className="fade-in mt-8 flex items-center gap-3 font-mono text-[13px] text-muted-foreground" style={rise(320)}>
            <LogoMark size={16} />
            <span>Docker · MIT · No telemetry</span>
          </div>
        </div>
        <LiveLibrary />
      </div>
    </section>;
}
