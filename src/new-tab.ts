import { quickAppAction } from "./lib/quick-actions";

export default () =>
  quickAppAction(
    [
      ["pane.split", { direction: "right" }],
      ["pane.move_to_new_tab", {}],
    ],
    "Creating tab",
    "Tab Created",
  );
