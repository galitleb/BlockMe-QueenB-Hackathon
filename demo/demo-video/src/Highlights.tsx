import {
  Easing,
  Interactive,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;

// Fades in and out over the length of the item it is placed in.
const useFade = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  return interpolate(
    frame,
    [0, 0.35 * fps, durationInFrames - 0.3 * fps, durationInFrames - 1],
    [0, 1, 1, 0],
    clamp,
  );
};

const SpotlightInner: React.FC<{ readonly style?: React.CSSProperties }> = ({
  style,
}) => {
  const opacity = useFade();
  return (
    <div
      style={{
        position: "absolute",
        borderRadius: 18,
        outline: "3px solid #ea4c89",
        boxShadow: "0 0 0 2000px rgba(13,12,34,.5)",
        ...style,
        opacity,
      }}
    />
  );
};

// Dims the tablet screen around one rectangle (in tablet screen pixels).
export const Spotlight = Interactive.create({
  Component: SpotlightInner,
  layout: "none",
  schema: { ...Interactive.baseSchema },
});

const SeverityCaptionInner: React.FC<{
  readonly level: string;
  readonly text: string;
  readonly color: string;
  readonly style?: React.CSSProperties;
}> = ({ level, text, color, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = useFade();
  return (
    <div
      dir="rtl"
      style={{
        position: "absolute",
        top: 56,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        ...style,
        opacity,
        translate: interpolate(
          frame,
          [0, 0.5 * fps],
          ["0px -30px", "0px 0px"],
          {
            ...clamp,
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          },
        ),
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 28,
          padding: "18px 18px 18px 40px",
          borderRadius: 60,
          background: "white",
          boxShadow: "0 16px 50px rgba(13,12,34,.35)",
          fontFamily: "'Mona Sans', Heebo, sans-serif",
          fontSize: 50,
          fontWeight: 700,
          color: "#0d0c22",
        }}
      >
        <span
          style={{
            background: color,
            borderRadius: 44,
            padding: "8px 30px",
          }}
        >
          {level}
        </span>
        <span>{text}</span>
      </div>
    </div>
  );
};

export const SeverityCaption = Interactive.create({
  Component: SeverityCaptionInner,
  layout: "none",
  schema: {
    ...Interactive.baseSchema,
    level: { type: "string", default: "", description: "Level" },
    text: { type: "string", default: "", description: "Text" },
    color: { type: "color", default: "#ffd98a", description: "Color" },
  },
});
