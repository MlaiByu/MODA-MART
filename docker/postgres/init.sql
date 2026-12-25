-- 主库初始化时预开启 pgvector 扩展（一库两用：业务表 + 向量表）
CREATE EXTENSION IF NOT EXISTS vector;
