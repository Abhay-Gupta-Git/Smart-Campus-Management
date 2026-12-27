const express = require("express");
const attendanceController = require("../controllers/attendanceController");
const { protect, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();
router.use(protect);
const roster=require("../controllers/rosterController");
router.get("/summary",authorizeRoles("student"),roster.summary);
router.route("/:id/roster").all(authorizeRoles("faculty","admin")).get(roster.roster).post(roster.roster);
router.get("/", authorizeRoles("admin", "faculty", "student"), attendanceController.listAttendance);
router.post(
  "/",
  authorizeRoles("admin", "faculty"),
  attendanceController.markAttendance,
);

module.exports = router;
