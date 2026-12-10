import { Router } from "express";
import { auth } from "../middleware/auth.js";
import {
  blockUser,
  confirmDigilockerKyc,
  getKycOptions,
  getMe,
  getPublicProfile,
  startDigilockerKyc,
  submitDrivingLicence,
  submitKyc,
  unblockUser,
  updateMe,
  verifyDrivingLicenceKyc,
  verifyPhone,
} from "../controllers/userController.js";

const router = Router();

router.get("/me", auth, getMe);
router.put("/me", auth, updateMe);
router.get("/kyc/options", auth, getKycOptions);
router.post("/me/kyc", auth, submitKyc);
router.post("/me/phone", auth, verifyPhone);
router.post("/me/driving-licence", auth, submitDrivingLicence);
router.post("/me/kyc/driving-licence", auth, verifyDrivingLicenceKyc);
router.post("/me/kyc/digilocker/start", auth, startDigilockerKyc);
router.post("/me/kyc/digilocker/confirm", auth, confirmDigilockerKyc);
router.get("/:id/profile", auth, getPublicProfile);
router.post("/:id/block", auth, blockUser);
router.post("/:id/unblock", auth, unblockUser);

export default router;
