import pkg from "../package.json" with { type: "json" };

export const VERSION: string = process.env.AIO_BUILD_VERSION || pkg.version;
