import { quickAppAction } from "./lib/quick-actions";

export default () => quickAppAction([["pane.split", { direction: "down" }]], "Splitting pane", "Pane Split Down");
