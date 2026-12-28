const express = require("express");
const classController = require("../controllers/classController");
const { protect, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);
router.post("/review",authorizeRoles("admin"),require("../middleware/rateLimit").createRateLimiter({windowMs:60000,limit:20,message:"Pause before the next review."}),require("../controllers/reviewController"));
router.post("/intelligence",require("../middleware/rateLimit").createRateLimiter({windowMs:60000,limit:90,message:"Please pause before asking again."}),require("../controllers/intelligence"));
router.post("/:id/substitute",authorizeRoles("admin"),require("../controllers/repairController").substitute);
const calendar = require("../controllers/calendarController");
router.post("/:id/absence",authorizeRoles("admin"),require("../controllers/facultyBlockController"));
router.get("/demand",authorizeRoles("admin"),require("../controllers/demandController"));
router.get("/availability",calendar.availability);
router.get("/calendar",authorizeRoles("admin","faculty","student"),calendar.calendar);
router.post("/:id/occurrences",authorizeRoles("admin","faculty"),calendar.change);
router.route("/terms").get(authorizeRoles("admin"),require("../controllers/termController").manage)
  .post(authorizeRoles("admin"),require("../controllers/termController").manage);
router.post("/allocation", authorizeRoles("admin"), require("../controllers/allocationController"));
router.get("/", authorizeRoles("admin", "faculty", "student"), classController.listClasses);
router.get("/:id/students", authorizeRoles("admin", "faculty"), classController.listClassStudents);
router.post("/", authorizeRoles("admin"), classController.createClass);
router.put("/:id", authorizeRoles("admin"), classController.updateClass);
router.delete("/:id", authorizeRoles("admin"), classController.deleteClass);

module.exports = router;
