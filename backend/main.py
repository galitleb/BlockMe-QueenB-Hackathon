import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from routers import me, profiles, reports, blocklist, reports_auto

from routers import detect,community

app = FastAPI(title="BlockMe Backend API")
logger = logging.getLogger("uvicorn.error")


# Must stay above the CORS middleware: the last one added wraps the others, and without
# CORS headers on the response the browser would hide the error from the frontend.
@app.middleware("http")
async def unexpected_error_handler(request: Request, call_next):
    """Return unexpected server errors as {"error": ...}, and keep the details only in the log."""
    try:
        return await call_next(request)
    except Exception:
        logger.exception("Unexpected error in %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(reports.router)
app.include_router(me.router)
app.include_router(profiles.router)
app.include_router(blocklist.router)
app.include_router(reports_auto.router)

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": str(exc.detail)},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=400,
        content={"error": "Invalid request parameters"},
    )


app.include_router(detect.router)
app.include_router(community.router)


@app.get("/")
def health_check():
    return {"status": "ok", "message": "BlockMe server is running"}