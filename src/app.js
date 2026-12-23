import express from 'express';
import authRoutes from "./auth/auth.routes.js";
import profileRoutes from "./profile/profile.router.js";
import chatRoutes from "./chat/chat.routes.js";
import groupRoutes from "./group/group.routes.js";
import conversationRoutes from "./conversation/conversation.routes.js";
import mediaSendRoutes from "./mediaSend/mediaSend.routes.js";
import historyRoutes from "./history/history.routes.js";
import { errorHandler } from "./middlewares/errorHandler.js";
export const app = express();

app.use(express.json());
app.use('/dps', express.static('uploads/dps'));
app.use('/groupPic', express.static('uploads/groupPic'));

app.get('/', (req, res) => {
    res.send('Hello, World!');
});
app.use("/auth", authRoutes);
app.use("/profile", profileRoutes);
app.use("/chat", chatRoutes);
app.use("/conversations", conversationRoutes);
app.use("/groups", groupRoutes);
app.use("/mediaSend", mediaSendRoutes);
app.use("/history", historyRoutes);
app.use(errorHandler);