const requireAuth = (req, res, next) => {
  const { userId } = req.auth();
  // Clerk also accepts its session cookie, which browsers attach to forged
  // requests. A page can't forge the header, so insist on it
  if (!userId || !req.headers.authorization) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  req.userId = userId; // Clerk user id
  next();
};

export default requireAuth;
