import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { eq, or, desc, asc } from "drizzle-orm";
import { 
  type User, type InsertUser, type UpdateUser, type LoginRequest,
  type Review, type InsertReview,
  type Transaction, type InsertTransaction,
  type Product, type InsertProduct,
  type Document, type InsertDocument,
  type LicenseAgreement, type InsertLicenseAgreement,
  users, reviews, transactions, products, documents, licenseAgreements
} from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const sql = neon(process.env.DATABASE_URL);
const db = drizzle(sql);

export interface IStorage {
  // User methods
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByPhone(phone: string): Promise<User | undefined>;
  getUserByEmailOrPhone(emailOrPhone: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, user: UpdateUser): Promise<User | undefined>;
  updateUserBalance(id: string, amount: string): Promise<void>;
  
  // Review methods
  createReview(review: InsertReview & { userId: string }): Promise<Review>;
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
    const result = await db.insert(users).values(user).returning();
    return result[0];
  }

  async updateUser(id: string, user: UpdateUser): Promise<User | undefined> {
    const result = await db.update(users).set({ ...user, updatedAt: new Date() }).where(eq(users.id, id)).returning();
    return result[0];
  }

  async updateUserBalance(id: string, amount: string): Promise<void> {
    await db.update(users).set({ balance: amount, updatedAt: new Date() }).where(eq(users.id, id));
  }

  // Review methods
  async createReview(review: InsertReview & { userId: string }): Promise<Review> {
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
}

export const storage = new DatabaseStorage();
