import type {
  MarqLifestyleSlide,
  MarqMaterialPanel,
  MarqProductCard,
} from "@/types/marq";

const IMG = "/marq/images";
const VID = "/marq/video";

// Section 5 — auto-advancing lifestyle carousel (7 models)
export const lifestyleSlides: MarqLifestyleSlide[] = [
  { edition: "titanium", model: "CAPTAIN", accent: "cyan", href: "/p/1228429", poster: `${IMG}/marq2-product-captain.jpg`, video: `${VID}/captain.mp4`, watch: `${IMG}/marq-spec-captain.png` },
  { edition: "carbon", model: "GOLFER", accent: "green", href: "/p/1228429", poster: `${IMG}/marq2-product-carbon-golfer.jpg`, video: `${VID}/carbon-golfer.mp4`, watch: `${IMG}/marq-spec-carbon-golfer.png` },
  { edition: "carbon", model: "ATHLETE", accent: "yellow", href: "/p/1228429", poster: `${IMG}/marq2-product-carbon-athlete.jpg`, video: `${VID}/carbon-athlete.mp4`, watch: `${IMG}/marq-spec-carbon-athlete.png` },
  { edition: "titanium", model: "GOLFER", accent: "green", href: "/p/1228429", poster: `${IMG}/marq2-product-golfer.jpg`, video: `${VID}/golfer.mp4`, watch: `${IMG}/marq-spec-golfer.png` },
  { edition: "titanium", model: "ATHLETE", accent: "yellow", href: "/p/1228429", poster: `${IMG}/marq2-product-athlete.jpg`, video: `${VID}/athlete.mp4`, watch: `${IMG}/marq-spec-athlete.png` },
  { edition: "damascus", model: "ADVENTURER", accent: "red", href: "/p/1228429", poster: `${IMG}/marq2-product-adventurer.jpg`, video: `${VID}/adventurer.mp4`, watch: `${IMG}/marq-spec-damascus.png` },
  { edition: "titanium", model: "AVIATOR", accent: "blue", href: "/p/1228429", poster: `${IMG}/marq2-product-aviator.jpg`, video: `${VID}/aviator.mp4`, watch: `${IMG}/marq-spec-aviator.png` },
];

export const accentColor: Record<string, string> = {
  red: "#e76123",
  green: "#6BA055",
  yellow: "#DCDB55",
  blue: "#0074B8",
  cyan: "#8BC6D0",
  gold: "#d4af37",
};

// Section 9 — three material feature panels
export const materialPanels: MarqMaterialPanel[] = [
  {
    key: "damascus",
    background: `${IMG}/material-bg-01.jpg`,
    watch: `${IMG}/material-watch-01.png`,
    imageSide: "left",
  },
  {
    key: "carbon",
    background: `${IMG}/material-bg-02.jpg`,
    watch: `${IMG}/material-watch-02.png`,
    imageSide: "right",
  },
  {
    key: "titanium",
    background: `${IMG}/material-bg-03.jpg`,
    watch: `${IMG}/material-watch-03.png`,
    imageSide: "left",
  },
];

// Section 13 — final product carousel cards
export const productCards: MarqProductCard[] = [
  { edition: "damascus", model: "ADVENTURER", accent: "red", image: `${IMG}/marq-spec-damascus.png`, href: "#", isNew: true },
  { edition: "titanium", model: "ADVENTURER", accent: "gold", image: `${IMG}/marq-spec-adventurer.png`, href: "#" },
  { edition: "carbon", model: "GOLFER", accent: "green", image: `${IMG}/marq-spec-carbon-golfer.png`, href: "#" },
  { edition: "carbon", model: "ATHLETE", accent: "green", image: `${IMG}/marq-spec-carbon-athlete.png`, href: "#" },
  { edition: "titanium", model: "GOLFER", accent: "gold", image: `${IMG}/marq-spec-golfer.png`, href: "#" },
  { edition: "titanium", model: "ATHLETE", accent: "gold", image: `${IMG}/marq-spec-athlete.png`, href: "#" },
  { edition: "titanium", model: "AVIATOR", accent: "gold", image: `${IMG}/marq-spec-aviator.png`, href: "#" },
  { edition: "titanium", model: "CAPTAIN", accent: "gold", image: `${IMG}/marq-spec-captain.png`, href: "#" },
];

export const marqAssets = { IMG, VID };
