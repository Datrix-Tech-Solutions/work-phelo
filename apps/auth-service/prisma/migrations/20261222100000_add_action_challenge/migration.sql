-- CreateTable
CREATE TABLE "w_auth"."ActionChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectVersion" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActionChallenge_tokenHash_key" ON "w_auth"."ActionChallenge"("tokenHash");

-- CreateIndex
CREATE INDEX "ActionChallenge_userId_createdAt_idx" ON "w_auth"."ActionChallenge"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "w_auth"."ActionChallenge" ADD CONSTRAINT "ActionChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "w_auth"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
