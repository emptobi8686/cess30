import Link from "next/link";
import { FileText, Images, PlayCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cardMeta, isNew, isVideo, materialLabel, thumbnailFor } from "@/features/tutorials/materials";
import type { TutorialRow } from "@/features/tutorials/queries";

export type CardContext = {
  progress: ReadonlyMap<string, { status: string; percent_watched?: number | string | null }>;
  courseCodes: ReadonlyMap<string, string>;
  authors: ReadonlyMap<string, string>;
  now: Date;
};

/** One tutorial (video, PDF or image set), with only facts the row actually has. */
export function MaterialCard({ t, ctx }: { t: TutorialRow; ctx: CardContext }) {
  const thumb = thumbnailFor(t);
  const video = isVideo(t);
  const status = ctx.progress.get(t.id)?.status;
  const course = t.course_id ? ctx.courseCodes.get(t.course_id) : null;
  const by = ctx.authors.get(t.id) ?? t.creator_name;
  const meta = cardMeta(t);
  const Icon = video ? PlayCircle : t.content_type === "images" ? Images : FileText;

  return (
    <li className="group relative flex min-w-0 flex-row overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/40 sm:flex-col">
      <div className="relative aspect-video w-28 shrink-0 self-start bg-muted sm:w-full">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <Icon className="h-6 w-6 sm:h-10 sm:w-10" aria-hidden />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <div className="flex gap-1">
          <Badge variant="secondary">{materialLabel(t)}</Badge>
          {isNew(t.published_at, ctx.now) ? <Badge>New</Badge> : null}
        </div>
        <Link href={`/tutorials/${t.id}`} className="line-clamp-2 font-medium after:absolute after:inset-0 group-hover:underline">
          {t.title}
        </Link>
        <p className="truncate text-xs text-muted-foreground">{course ? `${course} · ` : ""}{t.topic}</p>
        {by ? <p className="truncate text-xs text-muted-foreground">By {by}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-x-2 pt-1 text-xs text-muted-foreground">
          {meta.map((m) => <span key={m}>{m}</span>)}
          {status === "completed" ? <span className="font-medium text-primary">Completed</span>
            : status === "in_progress" ? <span>In progress</span> : null}
        </div>
      </div>
    </li>
  );
}

export function MaterialGrid({ items, ctx }: { items: TutorialRow[]; ctx: CardContext }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((t) => <MaterialCard key={t.id} t={t} ctx={ctx} />)}
    </ul>
  );
}
