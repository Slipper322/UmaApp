from sqlalchemy import BigInteger, Boolean, Column, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
from sqlalchemy.orm import declarative_base, relationship
import datetime

Base = declarative_base()

class Uma(Base):
    __tablename__ = "umas"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    image_url = Column(String, nullable=True) # Локальный путь к картинке
    
    profiles = relationship("Profile", back_populates="uma", cascade="all, delete-orphan")

class Profile(Base):
    __tablename__ = "profiles"
    id = Column(Integer, primary_key=True, index=True)
    uma_id = Column(Integer, ForeignKey("umas.id"), nullable=False)
    description = Column(String) # Например "Рейтинг SS+"
    
    # Новая логика слотов (например: "sprint_1", "mile_2" и т.д. Если null - не активна)
    active_slot = Column(String, nullable=True, unique=True)
    
    created_at = Column(DateTime, default=lambda: datetime.datetime.now(datetime.timezone.utc))
    
    uma = relationship("Uma", back_populates="profiles")
    runs = relationship("RunResult", back_populates="profile", cascade="all, delete-orphan")
    veteran = relationship("UmaDumpVeteran", back_populates="profile", uselist=False)

class RunResult(Base):
    __tablename__ = "run_results"
    id = Column(Integer, primary_key=True, index=True)
    profile_id = Column(Integer, ForeignKey("profiles.id"), nullable=False)
    score = Column(Integer, nullable=False)
    run_date = Column(DateTime, default=lambda: datetime.datetime.now(datetime.timezone.utc))
    
    profile = relationship("Profile", back_populates="runs")


class UmaDumpImport(Base):
    __tablename__ = "umadump_imports"
    source_key = Column(String(64), primary_key=True)


class UmaDumpVeteran(Base):
    __tablename__ = "umadump_veterans"
    __table_args__ = (UniqueConstraint("viewer_id", "trained_chara_id"),)

    id = Column(Integer, primary_key=True)
    viewer_id = Column(String, nullable=False)
    trained_chara_id = Column(String, nullable=False, index=True)
    chara_id = Column(Integer, nullable=False)
    data = Column(JSON, nullable=False)
    available = Column(Boolean, nullable=False, default=True)
    profile_id = Column(Integer, ForeignKey("profiles.id"), nullable=True, unique=True)
    roster_style = Column(Integer, nullable=True)

    profile = relationship("Profile", back_populates="veteran")


class UmaDumpFile(Base):
    __tablename__ = "umadump_files"
    path = Column(String, primary_key=True)
    size = Column(BigInteger, nullable=False)
    mtime_ns = Column(BigInteger, nullable=False)
    account = Column(String, nullable=True)


class UmaDumpPendingRun(Base):
    __tablename__ = "umadump_pending_runs"
    source_key = Column(String(64), primary_key=True)
    data = Column(JSON, nullable=False)
