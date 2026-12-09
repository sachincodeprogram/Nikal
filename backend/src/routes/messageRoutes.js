import { Router } from "express";
import { getMessages, getUnread, markMessagesRead } from "../controllers/messageController.js";
import { auth } from "../middleware/auth.js";

const router = Router();

router.get("/unread", auth, getUnread);
router.get("/:bookingId", auth, getMessages);
router.post("/:bookingId/read", auth, markMessagesRead);

export default router;
