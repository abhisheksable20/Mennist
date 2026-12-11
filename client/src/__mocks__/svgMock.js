// Jest only: CRA's own SVG stub builds React 18 elements, which React 19 rejects
const React = require("react");

module.exports = {
  __esModule: true,
  default: "test-file-stub",
  ReactComponent: React.forwardRef((props, ref) => React.createElement("svg", { ...props, ref })),
};
