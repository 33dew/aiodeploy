import { connectMongo } from "./mongo.ts";
import { connectMysql } from "./mysql.ts";
import { connectPostgres } from "./postgres.ts";
import { connectRedis } from "./redis.ts";
import type { ExplorerFactory } from "./types.ts";

export const connectExplorer: ExplorerFactory = (engine, target) => {
  if (engine === "postgres") {
    return connectPostgres(target);
  }
  if (engine === "mysql") {
    return connectMysql(target);
  }
  if (engine === "mongodb") {
    return connectMongo(target);
  }
  return connectRedis(target);
};
