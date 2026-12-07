import mongoose from "mongoose";

const cached = globalThis._mongooseCache || (globalThis._mongooseCache = { conn: null, promise: null });

const connectDB = async () => {
    mongoose.set("strictQuery", true);

    if (cached.conn && mongoose.connection.readyState === 1) {
        return cached.conn;
    }

    if (!process.env.MONGODB_URI) {
        throw new Error("MONGODB_URI environment variable is not defined");
    }

    if (!cached.promise) {
        cached.promise = mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 5000,
            maxPoolSize: 10,
        }).then((db) => {
            console.log("MongoDB connected");
            return db;
        }).catch((err) => {
            cached.promise = null;
            throw err;
        });
    }

    cached.conn = await cached.promise;
    return cached.conn;
};

export default connectDB;