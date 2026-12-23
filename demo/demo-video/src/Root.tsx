import { Composition } from "remotion";
import { Demo } from "./Composition";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="Block4MeDemo"
      component={Demo}
      durationInFrames={3300}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        childLabel: "הטאבלט של הילדה",
        parentLabel: "הטלפון של ההורה",
      }}
    />
  );
};
