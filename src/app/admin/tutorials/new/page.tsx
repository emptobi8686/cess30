import Link from "next/link";
import { FileText, Images, Link2, Upload } from "lucide-react";
import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getAudienceOptions } from "@/features/audiences/server";
import { requireTutorialAuthorPage } from "@/lib/auth/access-server";
import { r2Config } from "@/lib/storage/r2";
import { aiAvailable } from "@/lib/ai/ai-config";
import { NewMaterialForm } from "../_components/material-form";
import { TutorialForm } from "../_components/tutorial-form";

export const dynamic = "force-dynamic";

const TYPES = {
  pdf: { title: "Upload a PDF", hint: "Lecture notes, past questions, references or practice questions.", icon: FileText },
  images: { title: "Upload images", hint: "Photos of notes, board work or solved questions: up to 20 images in one set.", icon: Images },
  video: { title: "Upload a video", hint: "An MP4 you recorded. Students watch it inside BLUEPRINT.", icon: Upload },
  link: { title: "Paste a video link", hint: "YouTube, Vimeo or an approved site.", icon: Link2 },
} as const;

export default async function NewTutorialPage(props: PageProps<"/admin/tutorials/new">) {
  await requireTutorialAuthorPage();
  const params = await props.searchParams;
  const videoReady = r2Config() !== null;
  const type = typeof params.type === "string" && params.type in TYPES ? (params.type as keyof typeof TYPES) : null;
  const { courses } = await getAudienceOptions();

  return (
    <AdminShell currentLabel="Tutorials">
      <div className="space-y-6">
        <PageHeader eyebrow="Tutor Studio" title={type ? TYPES[type].title : "Add material"}
          description="Everything starts as a draft. Students see it only after you publish." />
        {type === null ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(TYPES) as Array<keyof typeof TYPES>).map((key) => {
              const { title, hint, icon: Icon } = TYPES[key];
              const off = key === "video" && !videoReady;
              return (
                <li key={key}>
                  {off ? (
                    <div className="h-full rounded-xl border border-dashed p-4 text-sm text-muted-foreground" aria-disabled="true">
                      <Icon className="mb-2 h-5 w-5" aria-hidden />
                      <p className="font-medium">{title}</p>
                      <p>Not available yet: video storage is still being set up. Use a link for now.</p>
                    </div>
                  ) : (
                    <Link href={`/admin/tutorials/new?type=${key}`} className="block h-full rounded-xl border p-4 text-sm transition-colors hover:border-primary/50 hover:bg-muted/40">
                      <Icon className="mb-2 h-5 w-5 text-primary" aria-hidden />
                      <p className="font-medium">{title}</p>
                      <p className="text-muted-foreground">{hint}</p>
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Card><CardContent className="py-6">
            {type === "link" ? <TutorialForm courses={courses} />
              : type === "pdf" ? <NewMaterialForm kind="pdf" courses={courses} ai={aiAvailable() ? { enabled: true, sourceOnly: false } : null} />
                : type === "images" ? <NewMaterialForm kind="image" courses={courses} />
                : videoReady ? <NewMaterialForm kind="video_file" courses={courses} />
                  : <p className="text-sm text-muted-foreground">Video uploads are not set up yet. Paste a video link instead.</p>}
          </CardContent></Card>
        )}
        {type ? <Link href="/admin/tutorials/new" className="text-sm text-primary hover:underline">Choose a different type</Link> : null}
      </div>
    </AdminShell>
  );
}
