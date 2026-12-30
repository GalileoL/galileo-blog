import "dotenv/config";
import app from "./app.js";
import connectDB from "./lib/connectDB.js";
import { sweepTmp, scheduleSweep } from "./lib/cleanup.js";

const PORT = process.env.PORT || 3000;

try {
  await connectDB();
} catch (error) {
  console.error("Failed to connect to MongoDB:", error);
  process.exit(1);
}

app.listen(PORT, (error) => {
  if (error) {
    console.error("Failed to start the server:", error);
    process.exit(1);
  }
  scheduleSweep();
  sweepTmp();
  console.log(`Server is running on port ${PORT}`);
});
