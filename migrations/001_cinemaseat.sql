-- cinemaseat 初始 schema（基线与所有分支逐字节一致）。
-- 座位形态：每个场次一张 4 行座位图，列数 4/5/6 三种（座数 16/20/24），
-- 行标签固定 A..D，列号 1..col；座位唯一键 (show_id, row_label, col_num)。
-- 锁座台账 seat_locks 是锁的唯一事实来源：UNIQUE(show_id, seat_id) 保证同座并发只成一行，
-- expires_at 表达锁的存活期（过期锁不阻塞再锁，由应用层在事务内复用该行）。

CREATE TABLE cinemas (
  id   text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL
);

CREATE TABLE halls (
  id        text PRIMARY KEY,
  cinema_id text NOT NULL REFERENCES cinemas(id),
  name      text NOT NULL
);

CREATE TABLE shows (
  id               bigserial PRIMARY KEY,
  hall_id          text NOT NULL REFERENCES halls(id),
  title            text NOT NULL,
  start_time       timestamptz NOT NULL,
  base_price_cents integer NOT NULL CHECK (base_price_cents > 0),
  seat_rows        integer NOT NULL CHECK (seat_rows = 4),
  seat_cols        integer NOT NULL CHECK (seat_cols IN (4, 5, 6)),
  status           text NOT NULL DEFAULT 'onsale' CHECK (status IN ('onsale', 'closed'))
);

CREATE INDEX idx_shows_start_time ON shows (start_time, id);

CREATE TABLE seats (
  id         bigserial PRIMARY KEY,
  show_id    bigint NOT NULL REFERENCES shows(id),
  row_label  text NOT NULL CHECK (row_label IN ('A', 'B', 'C', 'D')),
  col_num    integer NOT NULL CHECK (col_num BETWEEN 1 AND 6),
  seat_label text NOT NULL,
  status     text NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'locked', 'sold')),
  UNIQUE (show_id, row_label, col_num)
);

CREATE INDEX idx_seats_show ON seats (show_id);

-- 锁台账：同一场次同一座位至多一行（并发锁座的物理防线）。
CREATE TABLE seat_locks (
  id         bigserial PRIMARY KEY,
  show_id    bigint NOT NULL REFERENCES shows(id),
  seat_id    bigint NOT NULL REFERENCES seats(id),
  locked_by  text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX uq_seat_locks_active_seat ON seat_locks (show_id, seat_id);
CREATE INDEX idx_seat_locks_expires ON seat_locks (expires_at);

-- 匿名会话：锁座与结账需要会话归属（两人抢座要能区分是谁）。
CREATE TABLE sessions (
  id         text PRIMARY KEY,
  created_at timestamptz NOT NULL
);