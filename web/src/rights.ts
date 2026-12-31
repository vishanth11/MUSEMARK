import { z } from "zod";
export const groups = {
  Usage: [
    "Personal",
    "Educational",
    "Editorial",
    "Commercial",
    "Portfolio",
    "Promotion",
  ],
  Reproduction: ["Digital copies", "Printing", "Merchandise"],
  Modification: ["Editing", "Cropping", "Derivatives", "Incorporation"],
  Distribution: [
    "Social media",
    "Website",
    "Redistribution",
    "Public sharing",
    "Commercial redistribution",
  ],
  Display: [
    "Exhibition",
    "Online publication",
    "Physical display",
    "Broadcast",
  ],
  "Artificial intelligence": [
    "AI training",
    "Training datasets",
    "Fine-tuning",
    "Inference reference",
    "Generative editing",
    "AI derivatives",
  ],
};
export const rules = Object.values(groups).flat();
export const choices = [
  "Allowed",
  "Conditional",
  "Request",
  "Prohibited",
] as const;
export const modes = ["Free", "Approval", "Negotiated"] as const;
const short = z.string().trim().max(180),
  long = z.string().trim().max(1500);
export const profile = z.object({
  name: short.min(1),
  bio: long,
  url: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]),
});
export const meta = z.object({
  title: short.min(1),
  description: long,
  category: short.min(1),
  tags: short,
  created: z.iso.date(),
  disclosure: z.enum([
    "Human-created",
    "AI-assisted",
    "AI-generated",
    "Collaborative / mixed",
  ]),
  details: long,
  parent: short,
  relation: short,
});
export const terms = z.object({
  mode: z.enum(modes),
  rights: z.array(z.enum(choices)).length(rules.length),
  credit: short,
  territory: short.min(1),
  days: z.int().min(0).max(36500),
  exclusive: z.boolean(),
  limits: short,
  conditions: long,
  price: short,
});
export type Terms = z.infer<typeof terms>;
export function template(allow: string[]): Terms {
  return {
    mode: "Free",
    rights: rules.map((r) => (allow.includes(r) ? "Allowed" : "Prohibited")),
    credit: "Credit the artist",
    territory: "Worldwide",
    days: 0,
    exclusive: false,
    limits: "",
    conditions: "",
    price: "",
  };
}
export type Artist = z.infer<typeof profile> & { id: string };
export type Version = Terms & { date: string; hash: string };
export type Art = z.infer<typeof meta> & {
  id: string;
  owner: string;
  date: string;
  hash: string;
  file: string;
  storage: string;
  versions: Version[];
  demo: boolean;
};
export type Grant = {
  id: string;
  art: string;
  user: string;
  v: number;
  status: "Pending" | "Issued" | "Rejected";
  accepted: string;
  issued: string;
  expires: string;
  scope: string[];
  note: string;
  hash: string;
  issuer: string;
  title: string;
};
export type State = {
  artists: Artist[];
  works: Art[];
  grants: Grant[];
  me: string;
  events: string[];
  shelby: boolean;
};
export function active(g: Grant) {
  return (
    g.status === "Issued" && (!g.expires || Date.parse(g.expires) > Date.now())
  );
}
export function summary(t: Terms, scope: string[] = []) {
  return (
    choices
      .map((c) => {
        const list = rules.filter(
          (r, i) => (scope.includes(r) ? "Allowed" : t.rights[i]) === c,
        );
        return list.length ? c + ": " + list.join(", ") + ". " : "";
      })
      .join("") +
    " " +
    [
      t.credit || "No credit required",
      t.territory,
      t.days ? t.days + " days" : "No expiry",
      t.exclusive ? "Exclusive" : "Non-exclusive",
      t.limits,
      t.conditions,
      t.price,
    ]
      .filter(Boolean)
      .join(" · ")
  );
}
