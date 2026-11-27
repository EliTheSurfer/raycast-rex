import { quickAppAction } from "./lib/quick-actions";

export default () => quickAppAction([["pane.zoom", {}]], "Toggling zoom", "Pane Zoom Toggled");
