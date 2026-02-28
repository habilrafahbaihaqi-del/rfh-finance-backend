const express = require("express");
const cors = require("cors");
require("dotenv").config(); // Wajib di atas biar bisa baca file .env

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// Bikin kunci rahasia buat JWT (idealnya ditaruh di .env, tapi buat sekarang kita tulis di sini aja biar cepet)
const JWT_SECRET = process.env.JWT_SECRET || "rahasia_negara_123";

// Tambahan import khusus untuk Prisma
const { PrismaClient } = require("@prisma/client");
const { Pool } = require("pg");
const { PrismaPg } = require("@prisma/adapter-pg");

const app = express();

// ==========================================
// PERBAIKAN WAJIB BUAT RENDER.COM
// Render bakal ngasih Port dinamis, jadi nggak bisa dipatok 5000 doang
const PORT = process.env.PORT || 5000;
// ==========================================

// Setup jembatan (adapter) PostgreSQL pakai kunci Neon lu
const connectionString =
  "postgresql://neondb_owner:npg_Z7iJVQhvoA4M@ep-flat-dew-a151y4wj-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);

// Inisialisasi Prisma DENGAN adapter tersebut
const prisma = new PrismaClient({ adapter });

// Tes koneksi biar di terminal kelihatan nyambung atau nggak
pool.connect((err) => {
  if (err) {
    console.error("Gagal nyambung ke Neon DB bro:", err.stack);
  } else {
    console.log("Mantap! Sukses nembus ke Database Neon di Awan! ☁️");
  }
});

// Middleware wajib
app.use(cors());
app.use(express.json());

// Endpoint dasar buat ngetes server
app.get("/", (req, res) => {
  res.send("Server backend catatan belanja siap menerima perintah, bro!");
});

// Endpoint POST buat bikin user baru
app.post("/api/users", async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const newUser = await prisma.user.create({
      data: { name, email, password },
    });
    res.status(201).json({ message: "User berhasil dibuat!", data: newUser });
  } catch (error) {
    res.status(500).json({ error: "Gagal bikin user bro." });
  }
});

// ==========================================
// ENDPOINT AUTENTIKASI (LOGIN & REGISTER)
// ==========================================

// 1. Endpoint REGISTER (Bikin Akun)
app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // 1. Validasi Email wajib @gmail.com
    if (!email.endsWith("@gmail.com")) {
      return res
        .status(400)
        .json({ error: "Email wajib menggunakan domain @gmail.com bro!" });
    }

    // 2. Validasi Password (Minimal 8 karakter, ada huruf, ada angka)
    const hasLetter = /[a-zA-Z]/.test(password);
    const hasNumber = /[0-9]/.test(password);

    if (password.length < 8 || !hasLetter || !hasNumber) {
      return res.status(400).json({
        error:
          "Password wajib minimal 8 karakter dan harus mengandung kombinasi huruf dan angka!",
      });
    }

    // Cek dulu, emailnya udah pernah didaftarin belum?
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res
        .status(400)
        .json({ error: "Duh bro, email ini udah kepakai!" });
    }

    // Acak (hash) password-nya biar aman
    const hashedPassword = await bcrypt.hash(password, 10);

    // Simpen user baru ke database
    const newUser = await prisma.user.create({
      data: {
        name: name,
        email: email,
        password: hashedPassword,
      },
    });

    res
      .status(201)
      .json({ message: "Mantap! Akun berhasil dibuat, silakan login." });
  } catch (error) {
    console.error("Error Register:", error);
    res.status(500).json({ error: "Waduh, gagal bikin akun nih." });
  }
});

// 2. Endpoint LOGIN (Masuk Akun)
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Cari user berdasarkan email
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(400).json({ error: "Email atau password salah bro!" });
    }

    // Cocokin password yang diketik sama password yang di-hash di database
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(400).json({ error: "Email atau password salah bro!" });
    }

    // Kalau sukses, buatin tiket (Token JWT) yang berlaku 1 hari
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, {
      expiresIn: "1d",
    });

    // Kirim token dan data user ke frontend
    res.status(200).json({
      message: "Login sukses! Selamat datang.",
      token: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Error Login:", error);
    res.status(500).json({ error: "Gagal login karena server ngambek." });
  }
});

// ==========================================

// Endpoint POST Transaksi Baru
app.post("/api/transactions", async (req, res) => {
  try {
    const { userId, totalAmount, items, transactionDate } = req.body;

    const newTransaction = await prisma.transaction.create({
      data: {
        userId: userId,
        totalAmount: totalAmount,
        transactionDate: transactionDate
          ? new Date(transactionDate)
          : new Date(),
        items: {
          create: items.map((item) => ({
            itemName: item.itemName,
            category: item.category,
            quantity: item.quantity,
            pricePerItem: item.pricePerItem,
            subtotal: item.subtotal,
          })),
        },
      },
    });

    res.status(201).json({
      message: "Transaksi berhasil disimpan bro!",
      data: newTransaction,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Gagal nyimpen transaksi nih." });
  }
});

// Endpoint GET buat nampilin semua riwayat belanja milik user tertentu
app.get("/api/transactions/user/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    const transactions = await prisma.transaction.findMany({
      where: {
        userId: parseInt(userId),
      },
      include: {
        items: true,
      },
      orderBy: {
        transactionDate: "desc",
      },
    });

    res.status(200).json({
      message: "Berhasil ngambil riwayat belanja bro!",
      data: transactions,
    });
  } catch (error) {
    console.error("Error pas narik data:", error);
    res.status(500).json({ error: "Gagal ngambil data dari database nih." });
  }
});

// Endpoint DELETE buat ngehapus 1 sesi/nota belanja beserta barang-barangnya
app.delete("/api/transactions/:id", async (req, res) => {
  try {
    const transactionId = parseInt(req.params.id);

    await prisma.transactionItem.deleteMany({
      where: { transactionId: transactionId },
    });

    await prisma.transaction.delete({
      where: { id: transactionId },
    });

    res.status(200).json({
      message: "Sip bro, data nota dan barangnya berhasil dihapus permanen!",
    });
  } catch (error) {
    console.error("Error pas ngehapus:", error);
    res.status(500).json({ error: "Gagal ngehapus data dari database." });
  }
});

// Endpoint PUT buat ngedit detail 1 barang aja (TransactionItem)
app.put("/api/transaction-items/:id", async (req, res) => {
  try {
    const itemId = parseInt(req.params.id);
    const { itemName, category, quantity, pricePerItem, subtotal } = req.body;

    const updatedItem = await prisma.transactionItem.update({
      where: { id: itemId },
      data: {
        itemName: itemName,
        category: category,
        quantity: quantity,
        pricePerItem: pricePerItem,
        subtotal: subtotal,
      },
    });

    res.status(200).json({
      message: "Data barang berhasil di-update!",
      data: updatedItem,
    });
  } catch (error) {
    console.error("Error pas ngedit:", error);
    res.status(500).json({ error: "Gagal ngedit data barang." });
  }
});

// Endpoint GET buat laporan bulanan (ngitung total per kategori)
app.get("/api/reports/monthly/:userId", async (req, res) => {
  try {
    const userId = parseInt(req.params.userId);

    const { month, year } = req.query;
    const targetMonth = month ? parseInt(month) : new Date().getMonth() + 1;
    const targetYear = year ? parseInt(year) : new Date().getFullYear();

    const startDate = new Date(targetYear, targetMonth - 1, 1);
    const endDate = new Date(targetYear, targetMonth, 1);

    const transactions = await prisma.transaction.findMany({
      where: {
        userId: userId,
        transactionDate: {
          gte: startDate,
          lt: endDate,
        },
      },
      include: {
        items: true,
      },
    });

    const categoryTotals = {};
    let grandTotal = 0;

    transactions.forEach((nota) => {
      nota.items.forEach((barang) => {
        if (!categoryTotals[barang.category]) {
          categoryTotals[barang.category] = 0;
        }
        categoryTotals[barang.category] += barang.subtotal;
        grandTotal += barang.subtotal;
      });
    });

    const reportData = Object.keys(categoryTotals).map((category) => ({
      category: category,
      total: categoryTotals[category],
    }));

    res.status(200).json({
      message: `Laporan bulan ${targetMonth}/${targetYear} sukses ditarik!`,
      grandTotal: grandTotal,
      data: reportData,
    });
  } catch (error) {
    console.error("Error narik laporan:", error);
    res.status(500).json({ error: "Waduh, gagal bikin laporan bulanan." });
  }
});

// Nyalain server
app.listen(PORT, () => {
  console.log(`Server udah ngegas di port ${PORT} bro!`);
});
