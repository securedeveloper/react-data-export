// A development webpack build of src/dev-warnings.js with Create React App's own
// webpack config (react-scripts has no development build command, only a dev server).
process.env.NODE_ENV = "development";
process.env.BABEL_ENV = "development";
process.env.FAST_REFRESH = "false";
process.env.DISABLE_ESLINT_PLUGIN = "true";
// The fixture lists only production browsers; use that list for this build too.
process.env.BROWSERSLIST_ENV = "production";
require("react-scripts/config/env");
const path = require("path");
const webpack = require("webpack");
const config = require("react-scripts/config/webpack.config")("development");
config.entry = path.resolve(__dirname, "src/dev-warnings.js");
config.output = { ...config.output, path: path.resolve(__dirname, "build-dev-warnings"), filename: "dev-warnings.js" };
config.plugins = config.plugins.filter((p) => p.constructor.name !== "HtmlWebpackPlugin" && p.constructor.name !== "InterpolateHtmlPlugin");
webpack(config, (err, stats) => {
  if (err || stats.hasErrors()) {
    console.error(err ?? stats.toString({ all: false, errors: true }));
    process.exit(1);
  }
});
