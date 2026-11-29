-- DropForeignKey
ALTER TABLE "UserExpression" DROP CONSTRAINT "UserExpression_kind_type_expressionId_fkey";

-- AddForeignKey
ALTER TABLE "UserExpression" ADD CONSTRAINT "UserExpression_kind_type_expressionId_fkey" FOREIGN KEY ("kind", "type", "expressionId") REFERENCES "Expression"("kind", "type", "id") ON DELETE CASCADE ON UPDATE CASCADE;
