import { quickAppAction } from "./lib/quick-actions";

export default () => quickAppAction([["pane.focus.up", {}]], "Focusing pane", "Focused Up");
