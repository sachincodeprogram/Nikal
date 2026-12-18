import { Router } from "express";
import { getContact, getMessages, getUnread, markMessagesRead } from "../controllers/messageController.js";
import { auth } from "../middleware/auth.js";

const router = Router();

router.get("/unread", auth, getUnread);
router.get("/:bookingId/contact", auth, getContact);
router.get("/:bookingId", auth, getMessages);
router.post("/:bookingId/read", auth, markMessagesRead);

export default router;
