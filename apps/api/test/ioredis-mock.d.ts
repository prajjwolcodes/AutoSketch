// ioredis-mock ships no types; it mirrors ioredis's client API (tests only).
declare module "ioredis-mock" {
  import type Redis from "ioredis";
  const RedisMock: typeof Redis;
  export default RedisMock;
}
