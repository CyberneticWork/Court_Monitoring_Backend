import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import clientRoutes from './routes/client.routes';
import matterRoutes from './routes/matter.routes';
import courtRoutes from './routes/court.routes';
import documentRoutes from './routes/document.routes';
import taskRoutes from './routes/task.routes';
import calendarRoutes from './routes/calendar.routes';
import commRoutes from './routes/communication.routes';
import billingRoutes from './routes/billing.routes';
import dashboardRoutes from './routes/dashboard.routes';
import settingsRoutes from './routes/settings.routes';

const app = express();
const PORT = process.env.PORT || 4000;

// Middlewares
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:4200',
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded documents safely
const uploadDir = path.join(__dirname, '../uploads');
app.use('/uploads', express.static(uploadDir));

// Health check
app.get('/api/health', (req: Request, res: Response) => {
  res.json({
    status: 'online',
    service: 'LPMS Backend API',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Mount Routes according to Blueprint
app.use('/api/auth', authRoutes);
app.use('/api', userRoutes);
app.use('/api', clientRoutes);
app.use('/api', matterRoutes);
app.use('/api', courtRoutes);
app.use('/api', documentRoutes);
app.use('/api', taskRoutes);
app.use('/api', calendarRoutes);
app.use('/api', commRoutes);
app.use('/api', billingRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', settingsRoutes);

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled Server Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {})
  });
});

app.listen(PORT, () => {
  console.log(`=========================================`);
  console.log(`⚖️  LPMS Backend Server Running on Port ${PORT}`);
  console.log(`🔗 API Base: http://localhost:${PORT}/api`);
  console.log(`=========================================`);
});
