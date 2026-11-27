import { quickAppAction } from "./lib/quick-actions";

export default () => quickAppAction([["pane.split", { direction: "right" }]], "Splitting pane", "Pane Split Right");
