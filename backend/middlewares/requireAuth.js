const requireAuth = (req, res, next) => {
  const { userId } = req.auth();
  // Clerk also accepts its session cookie, which browsers attach to forged
  // requests. A page can't forge the header, so insist on it.
  // Clerk falls back to the cookie for any other spelling of "Bearer"
  if (!userId || !/^Bearer \S/.test(req.headers.authorization)) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  req.userId = userId; // Clerk user id
  next();
};

export default requireAuth;
