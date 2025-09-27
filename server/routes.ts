import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import session from "express-session";
import { storage } from "./storage";
import { 
  insertUserSchema, 
  loginSchema,
  insertLicenseAgreementSchema,
  type User,
  type InsertUser 
} from "@shared/schema";
import { z } from "zod";
import { sql } from "drizzle-orm";

// Extend session type to include user
declare module "express-session" {
  interface SessionData {
    userId?: string;
    user?: User;
  }
}

// Auth middleware
const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Authentication required" });
  }
  next();
};

// Admin middleware
const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session.user || (req.session.user.role !== "admin" && req.session.user.role !== "moderator")) {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
};

export async function registerRoutes(app: Express): Promise<Server> {
  // Require SESSION_SECRET in production
  if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET environment variable is required in production');
  }
  
  if (!process.env.SESSION_SECRET) {
    console.warn('⚠️  Warning: SESSION_SECRET not set. Using development secret. DO NOT use in production!');
  }

  // Trust proxy for secure cookies behind reverse proxy
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Session configuration
  app.use(session({
    secret: process.env.SESSION_SECRET || 'dev-secret-only-for-local-development',
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === 'production', // Secure cookies in production
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax'
    },
    name: 'sessionId' // Don't use default connect.sid
  }));

  // Auth Routes
  
  // Register endpoint
  app.post("/api/auth/register", async (req: Request, res: Response) => {
    try {
      const validatedData = insertUserSchema.parse(req.body);
      
      // Check if user already exists
      const existingByEmail = await storage.getUserByEmail(validatedData.email);
      if (existingByEmail) {
        return res.status(400).json({ message: "User with this email already exists" });
      }
      
      const existingByPhone = await storage.getUserByPhone(validatedData.phone);
      if (existingByPhone) {
        return res.status(400).json({ message: "User with this phone number already exists" });
      }

      // Create user
      const user = await storage.createUser(validatedData);
      
      // If user accepted license, record the acceptance
      if (validatedData.licenseAccepted) {
        const activeLicense = await storage.getActiveLicenseAgreement();
        if (activeLicense) {
          const ipAddress = req.ip || req.connection.remoteAddress || 'unknown';
          const userAgent = req.get('User-Agent') || 'unknown';
          
          await storage.recordLicenseAcceptance({
            userId: user.id,
            licenseAgreementId: activeLicense.id,
            ipAddress,
            userAgent
          });
        }
      }
      
      // Regenerate session to prevent session fixation
      req.session.regenerate((err) => {
        if (err) {
          console.error('Session regeneration error:', err);
          return res.status(500).json({ message: "Session error" });
        }
        req.session.userId = user.id;
        req.session.user = user;
        
        // Save session to ensure it's persisted
        req.session.save((saveErr) => {
          if (saveErr) {
            console.error('Session save error:', saveErr);
            return res.status(500).json({ message: "Session error" });
          }
          
          // Return user without password
          const { password, ...userWithoutPassword } = user;
          res.status(201).json({ 
            message: "Registration successful", 
            user: userWithoutPassword 
          });
        });
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Validation error", 
          errors: error.errors 
        });
      }
      console.error("Registration error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Login endpoint
  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const { emailOrPhone, password } = loginSchema.parse(req.body);
      
      // Find user by email or phone
      const user = await storage.getUserByEmailOrPhone(emailOrPhone);
      if (!user) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      // Check if user is active
      if (user.status === "suspended") {
        return res.status(403).json({ message: "Account suspended" });
      }

      // Validate password
      const isValidPassword = await storage.validatePassword(password, user.password);
      if (!isValidPassword) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      // Regenerate session to prevent session fixation
      req.session.regenerate((err) => {
        if (err) {
          console.error('Session regeneration error:', err);
          return res.status(500).json({ message: "Session error" });
        }
        req.session.userId = user.id;
        req.session.user = user;
        
        // Save session to ensure it's persisted
        req.session.save((saveErr) => {
          if (saveErr) {
            console.error('Session save error:', saveErr);
            return res.status(500).json({ message: "Session error" });
          }
          
          // Return user without password
          const { password: _, ...userWithoutPassword } = user;
          res.json({ 
            message: "Login successful", 
            user: userWithoutPassword 
          });
        });
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Validation error", 
          errors: error.errors 
        });
      }
      console.error("Login error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Logout endpoint
  app.post("/api/auth/logout", (req: Request, res: Response) => {
    req.session.destroy((err) => {
      if (err) {
        console.error("Logout error:", err);
        return res.status(500).json({ message: "Could not log out" });
      }
      // Clear sessionId cookie with exact same attributes as when set
      res.clearCookie('sessionId', {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax'
      });
      res.json({ message: "Logout successful" });
    });
  });

  // Get current user
  app.get("/api/auth/me", requireAuth, async (req: Request, res: Response) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Update session with latest user data
      req.session.user = user;
      
      // Return user without password
      const { password, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      console.error("Get current user error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // License Agreement Routes
  
  // Get current active license agreement (public endpoint)
  app.get("/api/license/current", async (req: Request, res: Response) => {
    try {
      const licenseAgreement = await storage.getActiveLicenseAgreement();
      if (!licenseAgreement) {
        return res.status(404).json({ message: "No active license agreement found" });
      }
      res.json({ licenseAgreement });
    } catch (error) {
      console.error("Get license agreement error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Get user's license acceptance history
  app.get("/api/license/history", requireAuth, async (req: Request, res: Response) => {
    try {
      const acceptances = await storage.getUserLicenseAcceptances(req.session.userId!);
      res.json({ acceptances });
    } catch (error) {
      console.error("Get license history error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Accept a license agreement
  app.post("/api/license/accept", requireAuth, async (req: Request, res: Response) => {
    try {
      const { licenseAgreementId } = req.body;
      
      if (!licenseAgreementId) {
        return res.status(400).json({ message: "License agreement ID is required" });
      }

      // Get client IP and user agent for tracking
      const ipAddress = req.ip || req.connection.remoteAddress || 'unknown';
      const userAgent = req.get('User-Agent') || 'unknown';

      const acceptance = await storage.recordLicenseAcceptance({
        userId: req.session.userId!,
        licenseAgreementId,
        ipAddress,
        userAgent
      });

      res.json({ 
        message: "License agreement accepted successfully", 
        acceptance 
      });
    } catch (error) {
      console.error("License acceptance error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Admin License Agreement Routes
  
  // Create new license agreement (admin only)
  app.post("/api/admin/license", requireAuth, requireAdmin, async (req: Request, res: Response) => {
    try {
      const validatedData = insertLicenseAgreementSchema.parse(req.body);
      const licenseAgreement = await storage.createLicenseAgreementAtomic(validatedData);
      res.status(201).json({ 
        message: "License agreement created successfully", 
        licenseAgreement 
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Validation error", 
          errors: error.errors 
        });
      }
      console.error("Create license agreement error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Get all license agreements (admin only)
  app.get("/api/admin/license", requireAuth, requireAdmin, async (req: Request, res: Response) => {
    try {
      const agreements = await storage.getAllLicenseAgreements();
      res.json({ agreements });
    } catch (error) {
      console.error("Get all license agreements error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Update license agreement (admin only)
  app.put("/api/admin/license/:id", requireAuth, requireAdmin, async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const validatedData = insertLicenseAgreementSchema.partial().parse(req.body);
      const licenseAgreement = await storage.updateLicenseAgreementAtomic(id, validatedData);
      if (!licenseAgreement) {
        return res.status(404).json({ message: "License agreement not found" });
      }
      
      res.json({ 
        message: "License agreement updated successfully", 
        licenseAgreement 
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Validation error", 
          errors: error.errors 
        });
      }
      console.error("Update license agreement error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Health check
  app.get("/api/health", (req: Request, res: Response) => {
    res.json({ 
      status: "ok", 
      timestamp: new Date().toISOString(),
      authenticated: !!req.session.userId 
    });
  });

  const httpServer = createServer(app);
  return httpServer;
}
