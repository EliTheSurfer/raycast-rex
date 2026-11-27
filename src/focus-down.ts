import { quickAppAction } from "./lib/quick-actions";

export default () => quickAppAction([["pane.focus.down", {}]], "Focusing pane", "Focused Down");
