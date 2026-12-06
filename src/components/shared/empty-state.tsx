import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sparkles } from "lucide-react";

type EmptyStateProps = {
  title: string;
  description: string;
  /** Optional next step, shown as a link button. */
  action?: { label: string; href: string };
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <Card className="border-dashed border-border bg-muted/30">
      <CardHeader className="items-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="h-5 w-5" aria-hidden />
        </div>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pb-6 text-center">
        <p className="text-sm leading-6 text-muted-foreground">{description}</p>
        {action ? (
          // A plain link styled as a button: it navigates, so it is announced as a link.
          <Link href={action.href} className={buttonVariants({ variant: "outline" })}>
            {action.label}
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}
