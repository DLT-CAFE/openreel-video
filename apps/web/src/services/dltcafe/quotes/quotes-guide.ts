// DLT Cafe: the Quotes guide. A short tour per screen of Batch Studio that spotlights one control
// at a time, written for creators who haven't used it before. Each step points at an element
// marked data-guide="<target>"; a step whose element isn't on screen is left out, and a step
// with no target shows as a centred card.

export type GuideScreen = "brief-new" | "brief" | "review" | "editor" | "exports";

export interface GuideStep {
  readonly target?: string;
  readonly title: string;
  readonly body: string;
}

const BRIEF_SETTINGS: readonly GuideStep[] = [
  { target: "brief-basics", title: "Name the batch", body: "Give the batch a name you'll recognise on Home. Brand and motion come from the brand preset, so colours, fonts and the @handle are always on brand." },
  { target: "brief-presenter", title: "Choose who's on screen", body: "Speaking actor uses a lip-synced take. Still cutout uses the character's stored picture with a slow push-in. No actor is typography only." },
  { target: "brief-characters", title: "Pick the characters", body: "Tick everyone you want in this batch. A \"no cutout\" tag means that character has no stored picture yet, so they can't appear as a still." },
  { target: "brief-themes", title: "Themes and backgrounds", body: "Type the themes, separated by commas, and pick the backgrounds: cream, paper or photo. Each one is combined with the characters to make the rows." },
  { target: "brief-script", title: "Script rules", body: "Set the voice, length and tone, plus phrases every script must use or avoid. These rules are checked on every row." },
  { target: "brief-social", title: "Caption and hashtags", body: "Caption length, how many hashtags, a call to action, and any tags or words that must never appear." },
  { target: "brief-models", title: "Models and shot shapes", body: "Which model makes each part (portrait, voice, actor take, lip sync…) and its price. Takes are shot wide so the actor isn't cut off at the shoulders; portraits and covers stay 9:16." },
  { target: "brief-allocation", title: "Check the plan", body: "Allocation decides how the combinations become rows. Before you go on, read the row count, duplicates, warnings and the table of planned rows." },
];

export const GUIDE_STEPS: Record<GuideScreen, readonly GuideStep[]> = {
  "brief-new": [
    { title: "Welcome to Quotes", body: "One brief makes a whole batch of 4:5 quote posts. You'll go through three stages: Brief (what to make), Review (check and approve each post) and Exports (the finished files). This guide shows you each control in turn." },
    ...BRIEF_SETTINGS.slice(0, 5),
    { target: "brief-scripts", title: "Paste your scripts", body: "Already have scripts? Paste them here, one per paragraph, and they fill the rows in order. The first sentence of each becomes the cover headline." },
    ...BRIEF_SETTINGS.slice(5),
    { target: "brief-create", title: "Create the rows", body: "This makes the batch and saves it as a folder. Nothing costs credits. You can close it any time and reopen it from Quotes on Home, right where you left off." },
  ],
  brief: [
    ...BRIEF_SETTINGS,
    { target: "brief-create", title: "Save the brief", body: "Saving changes the batch's settings and checks. Rows you've already edited keep their own choices." },
  ],
  review: [
    { target: "studio-tabs", title: "Three stages", body: "Brief holds the batch's settings, Review is where you check every post, and Exports writes the approved ones to disk. The batch saves as you go." },
    { target: "review-toolbar", title: "View and filter", body: "Switch between cover grid and table, then filter by status, character, theme or background to work through one group at a time." },
    { target: "review-rows", title: "One post per cover", body: "Click a cover (or a row, in table view) to open that post and edit it. The badge shows where it is: Draft → Script OK → Approved. An amber triangle means it has a warning to fix." },
    { target: "review-select", title: "Work on many at once", body: "Tick a post's box, or use Select all shown. A bar appears with batch actions: approve, reject, change background and more. Fields you've locked on a post are left alone." },
    { target: "studio-undo", title: "Undo anything", body: "Every change can be undone and redone, including batch actions and deletes. ⌘Z and ⇧⌘Z work too." },
    { target: "studio-guide", title: "Open this guide again", body: "Each screen has its own short guide. Click here whenever you want to see it." },
  ],
  editor: [
    { target: "editor-preview", title: "Live preview", body: "Play, scrub, or press Cover to see the still that's used as the thumbnail. Underneath: the models this post uses, the attached clip's shape, and any warnings to fix before you approve." },
    { target: "editor-approve", title: "Approve in two steps", body: "First approve the script, then approve the post once it looks right. Only fully approved posts can be exported. Reject keeps a reason; Reopen lets you edit again." },
    { target: "editor-choices", title: "Change this post", body: "Swap the character, presenter, background or theme for this post only. The preview updates straight away." },
    { target: "editor-script", title: "The script", body: "The first sentence becomes the cover headline, so keep it short: it has to fit in about three lines. Numbers and short forms get a spoken form for the voice." },
    { target: "editor-timing", title: "Phrases and timing", body: "Each line is one scene of the word build. Leave these empty for automatic breaks and a natural reading pace." },
    { target: "editor-social", title: "Caption and hashtags", body: "The text that goes with the post when you publish it. Notes are just for your team." },
    { target: "editor-media", title: "Presenter placement and media", body: "Move and size the presenter with the sliders. To use your own take, cutout or audio, paste the file's path and choose what it is." },
    { target: "editor-locks", title: "Locks and history", body: "Lock a field so batch actions never change it. Every saved version is kept below, and you can restore an older script." },
    { target: "editor-nav", title: "Move between posts", body: "Use ‹ and › to go to the previous or next post, or All rows to go back to the grid." },
  ],
  exports: [
    { target: "exports-summary", title: "Where the files go", body: "Approved posts are written to this folder. Each one gets an MP4, a cover PNG, a caption and hashtag text file, and an entry in the manifest." },
    { target: "exports-srt", title: "Captions file", body: "Tick this to also write an SRT subtitle file for each post." },
    { target: "exports-run", title: "Export the batch", body: "This exports every approved post that hasn't been exported at its current version. If you edit a post later, it shows up here again." },
    { target: "exports-grid", title: "One post at a time", body: "Export a single post, or export it again after a change. If a font is missing, export is blocked rather than using a stand-in." },
  ],
};

export const GUIDE_SEEN_KEY = (screen: GuideScreen) => `dltcafe.quotes.guide.${screen}`;

export interface Rect { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/**
 * Where to put the step card: below the spotlight if it fits, else above, else beside it, else
 * pinned to the bottom of the window (for targets taller than the window). Always on screen.
 */
export function placeCard(target: Rect | null, card: { width: number; height: number }, viewport: { width: number; height: number }, gap = 12, margin = 12): { left: number; top: number } {
  const clampX = (x: number) => Math.max(margin, Math.min(x, viewport.width - card.width - margin));
  const clampY = (y: number) => Math.max(margin, Math.min(y, viewport.height - card.height - margin));
  if (!target) return { left: clampX((viewport.width - card.width) / 2), top: clampY((viewport.height - card.height) / 2) };
  const below = target.top + target.height + gap;
  if (below + card.height <= viewport.height - margin) return { left: clampX(target.left), top: below };
  const above = target.top - gap - card.height;
  if (above >= margin) return { left: clampX(target.left), top: above };
  const right = target.left + target.width + gap;
  if (right + card.width <= viewport.width - margin) return { left: right, top: clampY(target.top) };
  const left = target.left - gap - card.width;
  if (left >= margin) return { left, top: clampY(target.top) };
  return { left: clampX(viewport.width - card.width - margin), top: clampY(viewport.height - card.height - margin) };
}
