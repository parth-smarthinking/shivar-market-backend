-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN "detail" TEXT;

-- AlterTable
ALTER TABLE "Village" ADD COLUMN "registeredFarmers" INTEGER;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Membership" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "villageCode" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'active',
    "reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Membership" ("id", "reason", "role", "state", "userId", "version", "villageCode") SELECT "id", "reason", "role", "state", "userId", "version", "villageCode" FROM "Membership";
DROP TABLE "Membership";
ALTER TABLE "new_Membership" RENAME TO "Membership";
CREATE UNIQUE INDEX "Membership_userId_villageCode_role_key" ON "Membership"("userId", "villageCode", "role");
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameMr" TEXT NOT NULL,
    "phoneMasked" TEXT NOT NULL,
    "phoneLookup" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'mr-IN',
    "color" TEXT NOT NULL DEFAULT '#5FE08F',
    "state" TEXT NOT NULL DEFAULT 'active',
    "privacyNotice" BOOLEAN NOT NULL DEFAULT true,
    "allowAssist" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_User" ("code", "color", "createdAt", "id", "locale", "nameEn", "nameMr", "phoneLookup", "phoneMasked", "state") SELECT "code", "color", "createdAt", "id", "locale", "nameEn", "nameMr", "phoneLookup", "phoneMasked", "state" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_code_key" ON "User"("code");
CREATE UNIQUE INDEX "User_phoneLookup_key" ON "User"("phoneLookup");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
