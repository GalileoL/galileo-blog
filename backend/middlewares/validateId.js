import mongoose from "mongoose";

// check an ObjectId from the url params or the body
const validateId = (name) => (req, res, next) => {
  const id = req.params[name] ?? req.body?.[name];
  if (!mongoose.isObjectIdOrHexString(id)) {
    return res.status(400).json({ message: `Invalid ${name}` });
  }
  next();
};

export default validateId;
