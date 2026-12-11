"use client";

import { useState } from "react";
import { CirclePlay } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";

// ---------------------------------------------------------------------------
// In-app player for the 5-minute project demo (silent screencast with
// burned-in subtitles). The MP4 is served from /public/demo as a static file.
// ---------------------------------------------------------------------------

export function DemoVideoButton({
  variant = "default",
  size = "default",
  className,
  label = "Watch 5-min demo",
}: {
  variant?: "default" | "secondary" | "outline" | "ghost" | "link";
  size?: "default" | "sm" | "lg" | "icon";
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant} size={size} className={className}>
          <CirclePlay className="size-4" />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="text-base">MedLink IPMS — full project walkthrough</DialogTitle>
          <DialogDescription className="text-xs">
            5:00 · silent (no audio) · burned-in subtitles · 1920×1080 · simulated data only
          </DialogDescription>
        </DialogHeader>
        {/* key forces a fresh element per open so playback restarts cleanly */}
        <video
          key={String(open)}
          src="/demo/smart-vitals-demo.mp4"
          controls
          autoPlay
          muted
          playsInline
          preload="metadata"
          className="aspect-video w-full rounded-lg border bg-black"
          aria-label="Five minute silent video demonstration of the MedLink IPMS Smart Vitals project with subtitles"
        />
      </DialogContent>
    </Dialog>
  );
}
