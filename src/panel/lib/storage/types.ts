/**
 * 二进制内容的存取边界。
 *
 * 当前唯一实现是 PostgreSQL `bytea`（见 ./pg.ts）：面板容器在 compose 里没有持久化卷，
 * 落盘会在 `docker compose up --build` 之后丢文件，而库有 `sparrow-pgdata` 卷 + pg_dump 备份。
 *
 * 有了这一层，将来附件量大到不该再塞库时，加一个 S3/MinIO 实现即可，
 * 业务代码（lib/services/**）不用改。**不要**在服务层直接 getattr 某个 store 的实现细节。
 */
export interface BlobInput {
  mimeType: string
  data: Buffer
}

/** 元信息：不含 data，读它不会把 TOAST 大字段拉出来 */
export interface BlobMeta {
  key: string
  mimeType: string
  size: number
  /** 内容哈希（hex）。对外 URL 用它做版本号，换内容即换 URL */
  sha256: string
  updatedAt: Date
}

export interface StoredBlob extends BlobMeta {
  data: Buffer
}

export interface BlobStore {
  /** 同 key 覆盖写；返回落库后的元信息（含新计算的 sha256） */
  put(key: string, input: BlobInput): Promise<BlobMeta>
  get(key: string): Promise<StoredBlob | null>
  /** 只取元信息；不存在返回 null */
  stat(key: string): Promise<BlobMeta | null>
  /** 删除；返回是否真的删掉了一行 */
  delete(key: string): Promise<boolean>
}
