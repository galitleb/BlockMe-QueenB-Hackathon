import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Img,
  Easing,
  Interactive,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { ChildTablet, ParentPhone } from "./Devices";
import "./fonts.css";

const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;
const ease = Easing.bezier(0.65, 0, 0.35, 1);

type Props = {
  readonly childLabel: string;
  readonly parentLabel: string;
};

const label: React.CSSProperties = {
  position: "absolute",
  top: 46,
  width: 736,
  textAlign: "center",
  fontFamily: "'Mona Sans', Heebo, sans-serif",
  fontSize: 48,
  fontWeight: 700,
  color: "#0d0c22",
};

const AlertPath: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <>
      <Interactive.Div
        name="Alert path"
        style={{
          position: "absolute",
          left: 741,
          top: 582,
          width: 233,
          borderTop: "6px dotted #ea4c89",
          clipPath: `inset(0px 0px 0px ${interpolate(
            frame,
            [92.6 * fps, 93.4 * fps],
            [100, 0],
            { ...clamp, easing: ease },
          )}%)`,
        }}
      />
      <Interactive.Div
        name="Alert shield"
        style={{
          position: "absolute",
          left: 822,
          top: 549,
          width: 72,
          height: 72,
          opacity: interpolate(
            frame,
            [92.5 * fps, 92.7 * fps, 93.25 * fps, 93.45 * fps],
            [0, 1, 1, 0],
            clamp,
          ),
          translate: interpolate(
            frame,
            [92.6 * fps, 93.4 * fps],
            ["100px 0px", "-100px 0px"],
            { ...clamp, easing: ease },
          ),
        }}
      >
        <Img
          src={staticFile("favicon.svg")}
          style={{ width: 72, height: 72 }}
        />
      </Interactive.Div>
    </>
  );
};

export const Demo: React.FC<Props> = ({ childLabel, parentLabel }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#f0ecff", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: -230,
          top: 640,
          width: 700,
          height: 700,
          borderRadius: "50%",
          background: "#ffecc0",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 1490,
          top: -260,
          width: 640,
          height: 640,
          borderRadius: "50%",
          background: "#d3efe5",
        }}
      />
      {/* Camera: outer = zoom, inner = pan (960 - focusX, 540 - focusY). */}
      <Interactive.Div
        name="Camera zoom"
        style={{
          position: "absolute",
          inset: 0,
          scale: interpolate(
            frame,
            [
              2 * fps,
              3.6 * fps,
              75.6 * fps,
              76.8 * fps,
              78.7 * fps,
              79.7 * fps,
              82.6 * fps,
              83.8 * fps,
              90.8 * fps,
              92.3 * fps,
              96.2 * fps,
              97.8 * fps,
              105 * fps,
              106.6 * fps,
            ],
            [1, 1.5, 1.5, 2.1, 2.1, 1.5, 1.5, 1.17, 1.17, 1, 1, 2.5, 2.5, 1],
            { ...clamp, easing: ease },
          ),
        }}
      >
        <Interactive.Div
          name="Camera pan"
          style={{
            position: "absolute",
            inset: 0,
            translate: interpolate(
              frame,
              [
                2 * fps,
                3.6 * fps,
                75.6 * fps,
                76.8 * fps,
                78.7 * fps,
                79.7 * fps,
                82.6 * fps,
                83.8 * fps,
                90.8 * fps,
                92.3 * fps,
                96.2 * fps,
                97.8 * fps,
                105 * fps,
                106.6 * fps,
              ],
              [
                "-400px 0px",
                "-400px -150px",
                "-400px -150px",
                "-400px -270px",
                "-400px -270px",
                "-400px -150px",
                "-400px -150px",
                "-400px -45px",
                "-400px -45px",
                "-62px 0px",
                "-62px 0px",
                "440px 145px",
                "440px 145px",
                "-62px 0px",
              ],
              { ...clamp, easing: ease },
            ),
          }}
        >
          <div style={{ ...label, left: 992 }} dir="rtl">
            {childLabel}
          </div>
          <ChildTablet />
          <Interactive.Div
            name="Parent side"
            style={{
              position: "absolute",
              inset: 0,
              opacity: interpolate(
                frame,
                [90.8 * fps, 91.6 * fps],
                [0, 1],
                clamp,
              ),
              translate: interpolate(
                frame,
                [90.8 * fps, 92.4 * fps],
                ["-300px 0px", "0px 0px"],
                { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) },
              ),
            }}
          >
            <div style={{ ...label, left: 152 }} dir="rtl">
              {parentLabel}
            </div>
            <ParentPhone />
          </Interactive.Div>
          <AlertPath />
        </Interactive.Div>
      </Interactive.Div>
      <Audio
        name="Notification chime"
        src={staticFile("notification.wav")}
        from={93.4 * fps}
      />
    </AbsoluteFill>
  );
};
