import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq, or, desc, asc, and, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { 
  type User, type InsertUser, type UpdateUser, type LoginRequest,
  type Review, type InsertReview,
  type Transaction, type InsertTransaction,
  type Product, type InsertProduct,
  type Document, type InsertDocument,
  type LicenseAgreement, type InsertLicenseAgreement,
  type UserLicenseAcceptance, type InsertUserLicenseAcceptance,
  type Translation, type InsertTranslation,
  type BalanceTransaction, type InsertBalanceTransaction,
  users, reviews, transactions, products, documents, licenseAgreements,
  userLicenseAcceptances, translations, balanceTransactions
} from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const connection = postgres(process.env.DATABASE_URL);
const db = drizzle(connection);

export interface IStorage {
  // User methods
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByPhone(phone: string): Promise<User | undefined>;
  getUserByEmailOrPhone(emailOrPhone: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, user: UpdateUser): Promise<User | undefined>;
  validatePassword(plainPassword: string, hashedPassword: string): Promise<boolean>;
  
  // Review methods
  createReview(review: InsertReview & { userId: string; autoModerationScore?: number; autoModerationFlags?: string; autoModeratedAt?: Date }): Promise<Review>;
  getReviewsByUser(userId: string): Promise<Review[]>;
  getApprovedReviews(): Promise<Review[]>;
  getAllReviews(): Promise<Review[]>;
  updateReviewStatus(id: string, status: string, moderatorId?: string, note?: string): Promise<Review | undefined>;
  
  // Transaction methods
  createTransaction(transaction: InsertTransaction & { userId: string }): Promise<Transaction>;
  getTransactionsByUser(userId: string): Promise<Transaction[]>;
  getAllTransactions(): Promise<Transaction[]>;
  updateTransactionStatus(id: string, status: string, adminNote?: string, processedBy?: string): Promise<Transaction | undefined>;
  
  // Product methods
  createProduct(product: InsertProduct): Promise<Product>;
  getProducts(): Promise<Product[]>;
  getActiveProducts(): Promise<Product[]>;
  updateProduct(id: string, product: Partial<InsertProduct>): Promise<Product | undefined>;
  
  // Document methods
  createDocument(document: InsertDocument): Promise<Document>;
  getActiveDocuments(): Promise<Document[]>;
  getAllDocuments(): Promise<Document[]>;
  updateDocument(id: string, document: Partial<InsertDocument>): Promise<Document | undefined>;
  
  // License agreement methods
  createLicenseAgreement(agreement: InsertLicenseAgreement): Promise<LicenseAgreement>;
  getActiveLicenseAgreement(): Promise<LicenseAgreement | undefined>;
  getAllLicenseAgreements(): Promise<LicenseAgreement[]>;
  updateLicenseAgreement(id: string, agreement: Partial<InsertLicenseAgreement>): Promise<LicenseAgreement | undefined>;
  deactivateAllLicenseAgreements(): Promise<void>;
  deactivateAllLicenseAgreementsExcept(exceptId: string): Promise<void>;
  createLicenseAgreementAtomic(agreement: InsertLicenseAgreement): Promise<LicenseAgreement>;
  updateLicenseAgreementAtomic(id: string, agreement: Partial<InsertLicenseAgreement>): Promise<LicenseAgreement | undefined>;
  
  // License acceptance methods
  recordLicenseAcceptance(acceptance: InsertUserLicenseAcceptance): Promise<UserLicenseAcceptance>;
  getUserLicenseAcceptances(userId: string): Promise<UserLicenseAcceptance[]>;
  
  // Translation methods
  createTranslation(translation: InsertTranslation): Promise<Translation>;
  getTranslations(entityType: string, entityId: string, language?: string): Promise<Translation[]>;
  updateTranslation(id: string, translation: Partial<InsertTranslation>): Promise<Translation | undefined>;
  
  // Balance transaction methods
  createBalanceTransaction(transaction: InsertBalanceTransaction): Promise<BalanceTransaction>;
  getUserBalanceTransactions(userId: string): Promise<BalanceTransaction[]>;
  processTransactionApproval(transactionId: string, adminId: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  // User methods
  async getUser(id: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return result[0];
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return result[0];
  }

  async getUserByPhone(phone: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
    return result[0];
  }

  async getUserByEmailOrPhone(emailOrPhone: string): Promise<User | undefined> {
    const result = await db.select().from(users)
      .where(or(eq(users.email, emailOrPhone), eq(users.phone, emailOrPhone)))
      .limit(1);
    return result[0];
  }

  async createUser(user: InsertUser): Promise<User> {
    // Hash password before storing
    const hashedPassword = await bcrypt.hash(user.password, 12);
    const result = await db.insert(users).values({
      ...user,
      password: hashedPassword
    }).returning();
    return result[0];
  }

  async updateUser(id: string, user: UpdateUser): Promise<User | undefined> {
    const result = await db.update(users).set({ ...user, updatedAt: new Date() }).where(eq(users.id, id)).returning();
    return result[0];
  }

  async validatePassword(plainPassword: string, hashedPassword: string): Promise<boolean> {
    return await bcrypt.compare(plainPassword, hashedPassword);
  }

  // Review methods
  async createReview(review: InsertReview & { userId: string; autoModerationScore?: number; autoModerationFlags?: string; autoModeratedAt?: Date }): Promise<Review> {
    const result = await db.insert(reviews).values(review).returning();
    return result[0];
  }

  async getReviewsByUser(userId: string): Promise<Review[]> {
    return await db.select().from(reviews).where(eq(reviews.userId, userId)).orderBy(desc(reviews.createdAt));
  }

  async getApprovedReviews(): Promise<Review[]> {
    return await db.select().from(reviews).where(eq(reviews.status, "approved")).orderBy(desc(reviews.createdAt));
  }

  async getAllReviews(): Promise<Review[]> {
    return await db.select().from(reviews).orderBy(desc(reviews.createdAt));
  }

  async updateReviewStatus(id: string, status: string, moderatorId?: string, note?: string): Promise<Review | undefined> {
    const updateData: any = { 
      status, 
      updatedAt: new Date(),
      moderatedAt: new Date()
    };
    if (moderatorId) updateData.moderatorId = moderatorId;
    if (note) updateData.moderatorNote = note;
    
    const result = await db.update(reviews).set(updateData).where(eq(reviews.id, id)).returning();
    return result[0];
  }

  // Transaction methods
  async createTransaction(transaction: InsertTransaction & { userId: string }): Promise<Transaction> {
    const result = await db.insert(transactions).values(transaction).returning();
    return result[0];
  }

  async getTransactionsByUser(userId: string): Promise<Transaction[]> {
    return await db.select().from(transactions).where(eq(transactions.userId, userId)).orderBy(desc(transactions.createdAt));
  }

  async getAllTransactions(): Promise<Transaction[]> {
    return await db.select().from(transactions).orderBy(desc(transactions.createdAt));
  }

  async updateTransactionStatus(id: string, status: string, adminNote?: string, processedBy?: string): Promise<Transaction | undefined> {
    const updateData: any = { 
      status, 
      updatedAt: new Date(),
      processedAt: new Date()
    };
    if (adminNote) updateData.adminNote = adminNote;
    if (processedBy) updateData.processedBy = processedBy;
    
    const result = await db.update(transactions).set(updateData).where(eq(transactions.id, id)).returning();
    return result[0];
  }

  // Product methods
  async createProduct(product: InsertProduct): Promise<Product> {
    const result = await db.insert(products).values(product).returning();
    return result[0];
  }

  async getProducts(): Promise<Product[]> {
    return await db.select().from(products).orderBy(asc(products.name));
  }

  async getActiveProducts(): Promise<Product[]> {
    return await db.select().from(products).where(eq(products.isActive, true)).orderBy(asc(products.name));
  }

  async updateProduct(id: string, product: Partial<InsertProduct>): Promise<Product | undefined> {
    const result = await db.update(products).set({ ...product, updatedAt: new Date() }).where(eq(products.id, id)).returning();
    return result[0];
  }

  // Document methods
  async createDocument(document: InsertDocument): Promise<Document> {
    const result = await db.insert(documents).values(document).returning();
    return result[0];
  }

  async getActiveDocuments(): Promise<Document[]> {
    return await db.select().from(documents).where(eq(documents.status, "active")).orderBy(asc(documents.displayOrder));
  }

  async getAllDocuments(): Promise<Document[]> {
    return await db.select().from(documents).orderBy(asc(documents.displayOrder));
  }

  async updateDocument(id: string, document: Partial<InsertDocument>): Promise<Document | undefined> {
    const result = await db.update(documents).set({ ...document, updatedAt: new Date() }).where(eq(documents.id, id)).returning();
    return result[0];
  }

  // License agreement methods
  async createLicenseAgreement(agreement: InsertLicenseAgreement): Promise<LicenseAgreement> {
    const result = await db.insert(licenseAgreements).values(agreement).returning();
    return result[0];
  }

  async getActiveLicenseAgreement(): Promise<LicenseAgreement | undefined> {
    const result = await db.select().from(licenseAgreements).where(eq(licenseAgreements.isActive, true)).orderBy(desc(licenseAgreements.createdAt)).limit(1);
    return result[0];
  }

  async getAllLicenseAgreements(): Promise<LicenseAgreement[]> {
    return await db.select().from(licenseAgreements).orderBy(desc(licenseAgreements.createdAt));
  }

  async updateLicenseAgreement(id: string, agreement: Partial<InsertLicenseAgreement>): Promise<LicenseAgreement | undefined> {
    const result = await db.update(licenseAgreements).set({ ...agreement, updatedAt: new Date() }).where(eq(licenseAgreements.id, id)).returning();
    return result[0];
  }

  // License acceptance methods
  async recordLicenseAcceptance(acceptance: InsertUserLicenseAcceptance): Promise<UserLicenseAcceptance> {
    // Record acceptance and update user fields atomically
    const result = await db.transaction(async (tx) => {
      // Insert acceptance record
      const acceptanceResult = await tx.insert(userLicenseAcceptances).values(acceptance).returning();
      
      // Update user's license fields
      await tx.update(users).set({
        licenseAccepted: true,
        licenseAcceptedAt: new Date(),
        updatedAt: new Date()
      }).where(eq(users.id, acceptance.userId));
      
      return acceptanceResult[0];
    });
    return result;
  }

  async getUserLicenseAcceptances(userId: string): Promise<UserLicenseAcceptance[]> {
    return await db.select().from(userLicenseAcceptances)
      .where(eq(userLicenseAcceptances.userId, userId))
      .orderBy(desc(userLicenseAcceptances.acceptedAt));
  }

  async deactivateAllLicenseAgreements(): Promise<void> {
    await db.update(licenseAgreements).set({ 
      isActive: false, 
      updatedAt: new Date() 
    });
  }

  async deactivateAllLicenseAgreementsExcept(exceptId: string): Promise<void> {
    await db.update(licenseAgreements).set({ 
      isActive: false, 
      updatedAt: new Date() 
    }).where(sql`${licenseAgreements.id} != ${exceptId}`);
  }

  async createLicenseAgreementAtomic(agreement: InsertLicenseAgreement): Promise<LicenseAgreement> {
    const result = await db.transaction(async (tx) => {
      // If this is being set as active, deactivate all other agreements first
      if (agreement.isActive) {
        await tx.update(licenseAgreements).set({ 
          isActive: false, 
          updatedAt: new Date() 
        });
      }
      
      // Create the new agreement
      const createResult = await tx.insert(licenseAgreements).values(agreement).returning();
      return createResult[0];
    });
    
    return result;
  }

  async updateLicenseAgreementAtomic(id: string, agreement: Partial<InsertLicenseAgreement>): Promise<LicenseAgreement | undefined> {
    const result = await db.transaction(async (tx) => {
      // First verify the target agreement exists
      const existing = await tx.select().from(licenseAgreements).where(eq(licenseAgreements.id, id)).limit(1);
      if (!existing.length) {
        return undefined;
      }
      
      // If this is being set as active, deactivate all other agreements first
      if (agreement.isActive) {
        await tx.update(licenseAgreements).set({ 
          isActive: false, 
          updatedAt: new Date() 
        }).where(sql`${licenseAgreements.id} != ${id}`);
      }
      
      // Update the target agreement
      const updateResult = await tx.update(licenseAgreements)
        .set({ ...agreement, updatedAt: new Date() })
        .where(eq(licenseAgreements.id, id))
        .returning();
      
      return updateResult[0];
    });
    
    return result;
  }

  // Translation methods
  async createTranslation(translation: InsertTranslation): Promise<Translation> {
    const result = await db.insert(translations).values(translation).returning();
    return result[0];
  }

  async getTranslations(entityType: string, entityId: string, language?: string): Promise<Translation[]> {
    const conditions = [
      eq(translations.entityType, entityType),
      eq(translations.entityId, entityId)
    ];
    
    if (language) {
      conditions.push(eq(translations.language, language));
    }

    return await db.select().from(translations)
      .where(and(...conditions))
      .orderBy(asc(translations.fieldName));
  }

  async updateTranslation(id: string, translation: Partial<InsertTranslation>): Promise<Translation | undefined> {
    const result = await db.update(translations).set({ ...translation, updatedAt: new Date() }).where(eq(translations.id, id)).returning();
    return result[0];
  }

  // Balance transaction methods
  async createBalanceTransaction(transaction: InsertBalanceTransaction): Promise<BalanceTransaction> {
    const result = await db.insert(balanceTransactions).values(transaction).returning();
    return result[0];
  }

  async getUserBalanceTransactions(userId: string): Promise<BalanceTransaction[]> {
    return await db.select().from(balanceTransactions)
      .where(eq(balanceTransactions.userId, userId))
      .orderBy(desc(balanceTransactions.createdAt));
  }

  async processTransactionApproval(transactionId: string, adminId: string): Promise<void> {
    // Start transaction for atomic balance update with SQL arithmetic
    await db.transaction(async (tx) => {
      // Get the transaction
      const transaction = await tx.select().from(transactions).where(eq(transactions.id, transactionId)).limit(1);
      if (!transaction[0] || transaction[0].status !== 'pending') {
        throw new Error('Transaction not found or already processed');
      }

      // Get current user balance for ledger record
      const user = await tx.select({
        id: users.id,
        balance: users.balance
      }).from(users).where(eq(users.id, transaction[0].userId)).limit(1);
      
      if (!user[0]) {
        throw new Error('User not found');
      }

      // Update transaction status
      await tx.update(transactions).set({
        status: 'approved',
        processedBy: adminId,
        processedAt: new Date(),
        updatedAt: new Date()
      }).where(eq(transactions.id, transactionId));

      // Update user balance using SQL arithmetic to prevent floating-point errors
      await tx.update(users).set({
        balance: sql`balance + ${transaction[0].amount}`,
        updatedAt: new Date()
      }).where(eq(users.id, transaction[0].userId));

      // Get the updated balance for ledger record
      const updatedUser = await tx.select({
        balance: users.balance
      }).from(users).where(eq(users.id, transaction[0].userId)).limit(1);

      // Create balance transaction record with exact values
      await tx.insert(balanceTransactions).values({
        userId: transaction[0].userId,
        transactionId: transactionId,
        type: 'credit',
        amount: transaction[0].amount,
        balanceBefore: user[0].balance,
        balanceAfter: updatedUser[0].balance,
        description: `Balance top-up approved by admin`
      });
    });
  }
}

export const storage = new DatabaseStorage();
